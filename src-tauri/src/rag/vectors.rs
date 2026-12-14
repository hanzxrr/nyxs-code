//! `vectors.bin` and what of it stays in memory.
//!
//! The file keeps every vector as it came (`f32`). Memory only has a copy in 8 bits, a quarter of
//! the size, which is enough to find the best candidates; the final order comes from the file.
//! That copy can't be turned back into the vector, so nothing here writes it: what goes to disk is
//! a vector just received or bytes of the file there was.

use std::collections::HashMap;
use std::fs;
use std::io::{BufReader, BufWriter, Error, Read, Result, Seek, SeekFrom, Write};
use std::path::Path;

pub const VECTORS_FILE: &str = "vectors.bin";
/// The compacted vectors until they take `vectors.bin`'s place.
pub const COMPACTING_FILE: &str = "vectors.bin.compacting";
const MAGIC: &[u8; 8] = b"NYXSVEC1";
const BUFFER: usize = 1 << 20;

pub fn header(model: &str, dim: usize) -> Vec<u8> {
    let mut h = MAGIC.to_vec();
    h.extend_from_slice(&(dim as u32).to_le_bytes());
    h.extend_from_slice(&(model.len() as u32).to_le_bytes());
    h.extend_from_slice(model.as_bytes());
    h
}

pub fn push_record(buf: &mut Vec<u8>, hash: &str, v: &[f32]) {
    buf.extend_from_slice(&(hash.len() as u16).to_le_bytes());
    buf.extend_from_slice(hash.as_bytes());
    for x in v {
        buf.extend_from_slice(&x.to_le_bytes());
    }
}

fn floats(bytes: &[u8]) -> impl Iterator<Item = f32> + '_ {
    bytes
        .as_chunks::<4>()
        .0
        .iter()
        .map(|b| f32::from_le_bytes(*b))
}

/// What to divide `v` by for its numbers to go from `-top` to `top`. Zero for a vector that is all
/// zeros, or a damaged one: it's then like nothing instead of like everything.
fn scale_to(v: &[f32], top: f32) -> f32 {
    let mut most = [0.0_f32; 8];
    for some in v.chunks(most.len()) {
        for (m, x) in most.iter_mut().zip(some) {
            let x = x.abs();
            *m = if x > *m { x } else { *m };
        }
    }
    let scale = most.iter().fold(0.0, |m: f32, x| m.max(*x)) / top;
    // So small that dividing by it overflows is also nothing.
    if scale.is_normal() && (1.0 / scale).is_finite() {
        scale
    } else {
        0.0
    }
}

/// Fills `buf` unless the file ends first.
fn read_whole(r: &mut impl Read, buf: &mut [u8]) -> Result<bool> {
    match r.read_exact(buf) {
        Ok(()) => Ok(true),
        Err(e) if e.kind() == std::io::ErrorKind::UnexpectedEof => Ok(false),
        Err(e) => Err(e),
    }
}

/// The vectors of a `vectors.bin`, used or not, each in a slot by its order in the file.
#[derive(Default, Clone)]
pub struct Vectors {
    dim: usize,
    /// `dim` numbers for each slot, from -127 to 127.
    small: Vec<i8>,
    /// What each slot's numbers are multiplied by to be about the original ones.
    scales: Vec<f32>,
    /// Where each slot's record starts in the file.
    starts: Vec<u64>,
    /// The slot of each hash's vector. A hash written twice takes two, and the first is used.
    slots: HashMap<String, usize>,
    /// Length of the file up to its last whole record: new ones go there.
    end: u64,
}

impl Vectors {
    /// No vectors yet, in a file with only its header.
    pub fn new(model: &str, dim: usize) -> Self {
        Vectors {
            dim,
            end: header(model, dim).len() as u64,
            ..Default::default()
        }
    }

    pub fn count(&self) -> usize {
        self.scales.len()
    }

    pub fn end(&self) -> u64 {
        self.end
    }

    pub fn slot(&self, hash: &str) -> Option<usize> {
        self.slots.get(hash).copied()
    }

    pub fn hashes(&self) -> impl Iterator<Item = &String> {
        self.slots.keys()
    }

    /// Room for `n` more and no further: growing by itself would take up to twice the size.
    pub fn reserve(&mut self, n: usize) {
        self.small.reserve_exact(n * self.dim);
        self.scales.reserve_exact(n);
        self.starts.reserve_exact(n);
        self.slots.reserve(n);
    }

    /// How many bytes its numbers have asked for.
    #[cfg(test)]
    pub fn room(&self) -> usize {
        self.small.capacity() + self.scales.capacity() * 4 + self.starts.capacity() * 8
    }

    /// Takes the vector of the record that is next in the file.
    pub fn add(&mut self, hash: &str, v: &[f32]) {
        let scale = scale_to(v, 127.0);
        if scale > 0.0 {
            let per = 1.0 / scale;
            // Rounds to the nearest; `f32::round` is a call for each number on most PCs' builds.
            self.small.extend(
                v.iter()
                    .map(|x| (x * per + 0.5_f32.copysign(*x)) as i8)
                    .take(self.dim),
            );
        }
        let slot = self.count();
        self.small.resize((slot + 1) * self.dim, 0);
        self.scales.push(scale);
        self.starts.push(self.end);
        self.slots.entry(hash.to_string()).or_insert(slot);
        self.end += (2 + hash.len() + self.dim * 4) as u64;
    }

    /// Reads a `vectors.bin` of `len` bytes. None when its header isn't for this model and dim.
    /// A record a crash cut short at the end is left out (and overwritten by the next ones).
    pub fn read(r: impl Read, len: u64, model: &str, dim: usize) -> Result<Option<Self>> {
        let mut r = BufReader::with_capacity(BUFFER, r);
        let wanted = header(model, dim);
        let mut start = vec![0; wanted.len()];
        if !read_whole(&mut r, &mut start)? || start != wanted {
            return Ok(None);
        }
        let mut all = Vectors::new(model, dim);
        let (mut head, mut record, mut whole) = ([0u8; 2], Vec::new(), Vec::new());
        while read_whole(&mut r, &mut head)? {
            let hash_len = u16::from_le_bytes(head) as usize;
            record.resize(hash_len + dim * 4, 0);
            if !read_whole(&mut r, &mut record)? {
                break;
            }
            let (hash, vector) = record.split_at(hash_len);
            let Ok(hash) = std::str::from_utf8(hash) else {
                break;
            };
            if all.count() == 0 {
                all.reserve(len.saturating_sub(all.end) as usize / (2 + record.len()));
            }
            whole.clear();
            whole.extend(floats(vector));
            all.add(hash, &whole);
        }
        Ok(Some(all))
    }

    /// About how close a slot's vector is to the query.
    pub fn score(&self, q: &Query, slot: usize) -> f32 {
        let small = &self.small[slot * self.dim..(slot + 1) * self.dim];
        // In whole numbers the compiler does many at once, which it can't with floats.
        let dot: i32 = small
            .iter()
            .zip(&q.small)
            .map(|(a, b)| i32::from(*a) * i32::from(*b))
            .sum();
        dot as f32 * self.scales[slot] * q.scale
    }

    /// A slot's record as it is in the file, once sure it's the one of `hash`: another Nyxs may
    /// have written the file anew since it was read.
    fn record<'a>(
        &self,
        file: &mut fs::File,
        slot: usize,
        hash: &str,
        buf: &'a mut Vec<u8>,
    ) -> Result<&'a [u8]> {
        file.seek(SeekFrom::Start(self.starts[slot]))?;
        buf.resize(2 + hash.len() + self.dim * 4, 0);
        file.read_exact(buf)?;
        let expected = (hash.len() as u16).to_le_bytes();
        if buf[..2] != expected || &buf[2..2 + hash.len()] != hash.as_bytes() {
            return Err(Error::other("it isn't the file that was read"));
        }
        Ok(buf)
    }

    /// How close each of these vectors (slot and hash) is to the query, from the file.
    pub fn exact(
        &self,
        dir: &Path,
        q: &Query,
        of: &[(usize, &str)],
    ) -> Result<HashMap<usize, f32>> {
        let mut file = fs::File::open(dir.join(VECTORS_FILE))?;
        let mut in_order = of.to_vec();
        in_order.sort_unstable();
        in_order.dedup();
        let mut buf = Vec::new();
        let mut scores = HashMap::with_capacity(in_order.len());
        for (slot, hash) in in_order {
            let record = self.record(&mut file, slot, hash, &mut buf)?;
            let vector = floats(&record[2 + hash.len()..]);
            scores.insert(slot, vector.zip(&q.whole).map(|(a, b)| a * b).sum());
        }
        Ok(scores)
    }

    /// Rewrites the file with only the records of `kept`, copied as they are, and drops the others
    /// from memory. For an index already saved whole and whose lock is held. The new file takes
    /// the old one's place only once complete; on any failure, or if the old one isn't exactly the
    /// one that was read, that one stays.
    pub fn compact(&mut self, dir: &Path, model: &str, kept: &[(usize, &str)]) -> Result<()> {
        let mut kept = kept.to_vec();
        kept.sort_unstable();
        kept.dedup_by_key(|(slot, _)| *slot);

        // Always the same name, so one a crash left behind is written over and not added to.
        let tmp = dir.join(COMPACTING_FILE);
        let written = self
            .copy_records(dir, &tmp, model, &kept)
            .and_then(|()| fs::rename(&tmp, dir.join(VECTORS_FILE)));
        if let Err(e) = written {
            let _ = fs::remove_file(&tmp);
            return Err(e);
        }

        // Moved down in place: there's never a second copy of them in memory.
        let mut slots = HashMap::with_capacity(kept.len());
        self.end = header(model, self.dim).len() as u64;
        for (new, (old, hash)) in kept.iter().enumerate() {
            self.small
                .copy_within(old * self.dim..(old + 1) * self.dim, new * self.dim);
            self.scales[new] = self.scales[*old];
            self.starts[new] = self.end;
            self.end += (2 + hash.len() + self.dim * 4) as u64;
            slots.insert(hash.to_string(), new);
        }
        self.small.truncate(kept.len() * self.dim);
        self.small.shrink_to_fit();
        self.scales.truncate(kept.len());
        self.starts.truncate(kept.len());
        self.slots = slots;
        Ok(())
    }

    fn copy_records(
        &self,
        dir: &Path,
        to: &Path,
        model: &str,
        kept: &[(usize, &str)],
    ) -> Result<()> {
        let from = dir.join(VECTORS_FILE);
        let stamp = || fs::metadata(&from).and_then(|m| Ok((m.len(), m.modified()?)));
        let changed = || Error::other("it changed since it was read");
        let before = stamp()?;
        if before.0 != self.end {
            return Err(changed());
        }
        let mut old = fs::File::open(&from)?;
        let mut start = header(model, self.dim);
        let wanted = start.clone();
        old.read_exact(&mut start)?;
        if start != wanted {
            return Err(changed());
        }
        let mut new = BufWriter::with_capacity(BUFFER, fs::File::create(to)?);
        new.write_all(&start)?;
        let mut buf = Vec::new();
        for (slot, hash) in kept {
            new.write_all(self.record(&mut old, *slot, hash, &mut buf)?)?;
        }
        new.into_inner().map_err(|e| e.into_error())?.sync_all()?;
        // A Nyxs from before the lock may have added something meanwhile.
        if stamp()? != before {
            return Err(changed());
        }
        Ok(())
    }
}

/// A search's vector, whole for the final order and in small whole numbers for the first one.
pub struct Query {
    whole: Vec<f32>,
    small: Vec<i16>,
    scale: f32,
}

impl Query {
    pub fn new(whole: Vec<f32>) -> Self {
        // The most that can't overflow an `i32` when added up over every dimension.
        let top = (i32::MAX / 127 / whole.len().max(1) as i32).clamp(1, 2047) as f32;
        let scale = scale_to(&whole, top);
        let small = whole
            .iter()
            .map(|x| {
                if scale > 0.0 {
                    (x / scale).round() as i16
                } else {
                    0
                }
            })
            .collect();
        Query {
            whole,
            small,
            scale,
        }
    }
}
