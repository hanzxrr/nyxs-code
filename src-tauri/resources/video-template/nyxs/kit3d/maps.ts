import * as THREE from "three";

/**
 * A copy of a texture with its own repeat, rotation or wrap (`change`), drawing the same picture. three marks the
 * picture itself as changed at every copy (`clone` and `needsUpdate` move its source's version), so the card was
 * sent the same 2048 px photo again for each material that tiles it, at every cut in the editor (agloe, 2026-12-09).
 * The picture hasn't changed: it goes to the card once; a copy with another wrap still gets its own.
 */
export function copyMap(t: THREE.Texture, change?: (copy: THREE.Texture) => void): THREE.Texture {
  const picture = t.source.version;
  const copy = t.clone();
  change?.(copy);
  copy.needsUpdate = true;
  copy.source.version = picture;
  return copy;
}
