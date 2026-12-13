//! How much the PC is reading back from the disk because it didn't fit in memory. A window whose
//! memory went to the disk freezes with the CPU idle, and nothing else tells it.

use std::sync::Mutex;

use windows_sys::Win32::System::Performance::{
    PdhAddEnglishCounterW, PdhCollectQueryData, PdhGetFormattedCounterValue, PdhOpenQueryW,
    PDH_FMT_COUNTERVALUE, PDH_FMT_DOUBLE,
};

const PAGE: f64 = 4096.0;

struct Counter {
    query: isize,
    counter: isize,
}

/// None: not opened yet. Some(None): this PC has no such counter.
static COUNTER: Mutex<Option<Option<Counter>>> = Mutex::new(None);

fn open() -> Option<Counter> {
    // Includes programs and mapped files read for the first time, not only the page file: either
    // way the one who asked waits for the disk.
    let path: Vec<u16> = "\\Memory\\Pages Input/sec\0".encode_utf16().collect();
    unsafe {
        let (mut query, mut counter) = (0isize, 0isize);
        (PdhOpenQueryW(std::ptr::null(), 0, &mut query) == 0
            && PdhAddEnglishCounterW(query, path.as_ptr(), 0, &mut counter) == 0
            && PdhCollectQueryData(query) == 0)
            .then_some(Counter { query, counter })
    }
}

/// MB a second read since the last time this was called.
pub fn since_last() -> Option<f64> {
    let mut all = super::lock(&COUNTER);
    let c = all.get_or_insert_with(open).as_ref()?;
    unsafe {
        let mut value: PDH_FMT_COUNTERVALUE = std::mem::zeroed();
        (PdhCollectQueryData(c.query) == 0
            && PdhGetFormattedCounterValue(
                c.counter,
                PDH_FMT_DOUBLE,
                std::ptr::null_mut(),
                &mut value,
            ) == 0)
            .then(|| value.Anonymous.doubleValue * PAGE / 1e6)
    }
}

#[cfg(test)]
mod tests {
    #[test]
    fn the_rate_is_read() {
        super::since_last();
        std::thread::sleep(std::time::Duration::from_millis(300));
        // A stripped Windows (some CI images) may not have the counter.
        if let Some(rate) = super::since_last() {
            println!("{rate:.2} MB/s");
            assert!(rate.is_finite() && rate >= 0.0);
        }
    }
}
