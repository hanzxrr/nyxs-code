import { LANDS_AT, RESOLVE_AT, RESOLVED_AT } from "./cues";
import { BLUR, CLOUD, COVER, CURRENTS, DABS, DABS_VERTEX, PICTURE, PICTURE_VERTEX, SCATTER, SWIRL } from "./shaders";

// The ink splash's scene, drawn with WebGL: a drop falls, its ink blooms into a cloud and the cloud
// settles into "Nyxs Code". It is remocn's InkBloom; worker.ts says which frame to draw.

/** The values of remocn's InkBloom the user chose; its times are in cues.ts. */
const SEED = 3;
const SINK = 0.33;

/** The scene is laid out in this space, whatever the window's size, and fitted to the window. */
const W = 1280;
const H = 800;
const U = H / 720;

/** A frame with everything on it: the cloud, its accent and the name still condensing. */
const WARM_UP_FRAME = RESOLVE_AT + 10;

const DROP_X = W / 2;
const DROP_Y = H * 0.17;
const NAME_H = 96 * U;
const NAME_TOP = DROP_Y + SINK * H * 0.98 - NAME_H / 2;

interface Ink {
  drop: string;
  name: string;
  accent: number[];
  /** The cloud's colour by density, thin to thick: while it blooms, and once it has thinned out. */
  bloom: number[][];
  thinned: number[][];
}

const DAY: Ink = {
  drop: "#120D33",
  name: "#121214",
  accent: rgb("#3B5BFD"),
  bloom: ["#C9B0FF", "#A77BFF", "#5A44C4", "#3B2A9E", "#120D33", "#120D33"].map(rgb),
  thinned: ["#D9C6FF", "#B994FF", "#8A66F0", "#6A4FD6", "#4B37B0", "#3B2A9E"].map(rgb),
};

/** On the dark paper: silver, and the thicker the brighter. The user chose it over a violet one. */
const NIGHT: Ink = {
  drop: "#F3F1F8",
  name: "#ECECEC",
  accent: rgb("#7F93FF"),
  bloom: ["#4A4760", "#716D8C", "#A09BBD", "#C9C4DE", "#ECE9F5", "#FFFFFF"].map(rgb),
  thinned: ["#34323F", "#4A4759", "#646078", "#827D99", "#A09BB8", "#BDB8D2"].map(rgb),
};

/** Pixels of the cloud for each unit of the scene. It is soft, so it needs no more on a big
 *  window; what feeds it is blurred and needs half; the currents that move it, hardly any. */
const CLOUD_SCALE = 1;
const DABS_SCALE = 0.5;
const CURRENTS_SCALE = 0.125;
/** How far past the window the cloud is worked out: the currents bring it in from there. */
const MARGIN = 90;
/** Room around the name for it to scatter into. */
const NAME_MARGIN = { x: 130, y: 110 };

/** "Nyxs Code" in Fraunces (regular, tracked -0.03em) as outlines, so the app needn't ship the
 *  font for one word. Its origin is the top left of a box W wide and NAME_H tall. */
const NAME_PATH =
  "M428.1 88.4Q428.1 89.2 427.5 89.7Q426.8 90.2 425.5 90.2H408.1Q406.7 90.2 406.1 89.7Q405.5 89.2 405.5 88.4Q405.5 87 407.4 86.3L410.4 85.5Q412.8 84.7 413.6 83.8Q414.3 82.9 414.3 80.8V33.3Q414.3 31.8 413.9 30.8Q413.5 29.8 411.9 27.9L407.5 22.5Q406.8 21.6 406.6 21.1Q406.3 20.7 406.3 20.1Q406.3 19.4 406.9 19Q407.4 18.7 408.3 18.7H417.1Q418.4 18.7 419.3 19.1Q420.2 19.6 421.1 20.9L464.1 76.5L462 80.9V28.1Q462 26 461.3 25.1Q460.6 24.1 458.1 23.4L455 22.5Q453.1 21.8 453.1 20.5Q453.1 19.6 453.7 19.1Q454.4 18.7 455.6 18.7H473.1Q474.4 18.7 475.1 19.1Q475.7 19.6 475.7 20.5Q475.7 21.8 473.8 22.5L470.7 23.4Q468.4 24.1 467.6 25Q466.8 25.9 466.8 28.1V77.6Q466.8 79.1 467.1 80Q467.3 81 468 81.9L471.2 86Q471.9 86.9 472.2 87.5Q472.4 88 472.4 88.6Q472.4 89.3 471.8 89.8Q471.3 90.2 470.2 90.2H459.8Q457.8 90.2 457.8 88.6Q457.8 87.8 457.5 87.2Q457.2 86.5 455.9 84.7L415.4 32.3L419.2 29.4V80.8Q419.2 82.9 419.9 83.8Q420.7 84.7 423.1 85.5L426.2 86.3Q428.1 87 428.1 88.4ZM509.5 84.1 503.9 95.2 484.2 49.8Q483.3 47.6 482.4 46.9Q481.4 46.2 479.1 45.7Q478.2 45.4 477.8 45Q477.4 44.6 477.4 43.9Q477.4 43.1 478 42.7Q478.6 42.2 479.7 42.2H500.3Q501.3 42.2 501.9 42.7Q502.5 43.1 502.5 43.9Q502.5 44.6 502.1 45Q501.7 45.4 500.6 45.6L498.4 46Q496 46.5 495.6 47.6Q495.1 48.8 496.3 51.7ZM500.7 100.2 504.9 90 506.2 87.2 520.2 52.1Q521.4 49.2 521 47.9Q520.5 46.6 518 46.2L515.7 45.8Q514.7 45.5 514.3 45.1Q513.8 44.6 513.8 43.9Q513.8 43.1 514.4 42.7Q515 42.2 516 42.2H530.7Q531.7 42.2 532.3 42.7Q532.9 43.1 532.9 43.9Q532.9 44.5 532.5 45Q532.1 45.4 531.1 45.7Q528.6 46.3 527.5 47.4Q526.3 48.4 525.2 51.1L505.7 99.7Q503.2 105.7 501 109Q498.8 112.2 496.2 113.5Q493.7 114.8 490.3 114.8Q485.1 114.8 482.1 112Q479.1 109.3 479.1 105.4Q479.1 102.6 480.4 101Q481.7 99.5 483.8 99.5Q486 99.5 487.1 100.8Q488.3 102.1 488.9 104.4L489.3 106.1Q489.6 108 490.5 108.9Q491.4 109.7 492.7 109.7Q494.1 109.7 495.3 109Q496.5 108.2 497.8 106.1Q499.1 104.1 500.7 100.2ZM553.2 64.5 556.6 66.4 545.2 81.5Q543.9 83.4 544.1 84.6Q544.4 85.8 546.7 86.3L548.7 86.7Q549.6 87 550 87.4Q550.4 87.8 550.4 88.5Q550.4 89.2 549.8 89.7Q549.2 90.2 548.1 90.2H534.1Q533 90.2 532.4 89.7Q531.8 89.2 531.8 88.4Q531.8 87.8 532.3 87.4Q532.7 86.9 533.8 86.5Q535.2 86 536.2 85.4Q537.3 84.7 538.4 83.5Q539.5 82.3 541 80.3ZM551.8 49.6 562.2 63.5 562.7 64.1 576.6 82.4Q578.2 84.6 579.2 85.4Q580.1 86.2 581.6 86.6Q582.5 87 583 87.4Q583.4 87.9 583.4 88.5Q583.4 89.3 582.7 89.8Q582.1 90.2 581.1 90.2H561.3Q560.2 90.2 559.5 89.8Q558.9 89.3 558.9 88.5Q558.9 87.9 559.3 87.5Q559.7 87 560.6 86.8L562.6 86.5Q564.6 86.1 564.8 85.3Q565.1 84.4 563.9 82.9L552.7 67.8L552.2 67.2L539.4 49.8Q537.9 47.8 536.9 47.1Q535.8 46.3 534.3 45.9Q533.2 45.5 532.8 45.1Q532.4 44.7 532.4 44Q532.4 43.1 533 42.7Q533.6 42.2 534.7 42.2H554.2Q555.3 42.2 555.9 42.7Q556.5 43.1 556.5 43.9Q556.5 44.5 556.2 45Q555.8 45.4 555 45.6L553 46.1Q551.1 46.5 550.9 47.3Q550.8 48.2 551.8 49.6ZM561.3 67.3 558 65.3 569 50.9Q570.4 49 570.1 47.8Q569.9 46.6 567.5 46.1L565.5 45.6Q564.6 45.4 564.2 45Q563.8 44.5 563.8 43.9Q563.8 43.1 564.4 42.7Q565 42.2 566.1 42.2H580.2Q581.3 42.2 581.9 42.7Q582.4 43.1 582.4 44Q582.4 44.6 582 45Q581.6 45.4 580.4 45.9Q578.4 46.6 577 47.8Q575.6 49.1 573.2 52ZM604 44.9Q600.1 44.9 597.9 46.9Q595.7 48.9 595.7 52.1Q595.7 54 596.6 55.6Q597.5 57.2 599.9 58.5Q602.3 59.8 606.8 60.9Q613.8 62.6 617.8 64.9Q621.8 67.3 623.4 70.3Q625.1 73.4 625.1 77Q625.1 83.5 620.4 87.4Q615.8 91.4 607.1 91.4Q603.9 91.4 601.8 90.8Q599.8 90.3 598.4 89.7Q597.1 89.1 596 89.1Q595 89.1 594.4 89.7Q593.8 90.3 593.3 90.9Q592.8 91.4 591.9 91.4Q591.2 91.4 590.8 91Q590.4 90.6 590 89.5L586.3 78.7Q585.9 77.3 586 76.4Q586.2 75.4 587.1 75.1Q588.1 74.7 588.8 75.1Q589.5 75.5 590.1 76.5Q592.4 80.7 595 83.1Q597.6 85.6 600.5 86.6Q603.5 87.6 606.6 87.6Q611.4 87.6 613.8 85.6Q616.2 83.5 616.2 80.1Q616.2 78.2 615.2 76.5Q614.2 74.8 611.5 73.4Q608.8 72 603.8 70.7Q597.6 69.3 593.9 67.1Q590.2 64.9 588.6 61.9Q587 58.9 587 55Q587 50.9 589 47.8Q591.1 44.7 594.8 42.9Q598.5 41.2 603.5 41.2Q606.7 41.2 608.7 41.8Q610.7 42.4 612 43Q613.3 43.7 614.3 43.7Q615.4 43.7 616 43Q616.6 42.4 617.2 41.8Q617.7 41.2 618.6 41.2Q619.1 41.2 619.6 41.6Q620 42 620.2 43L623.1 53.3Q623.5 54.7 623.4 55.7Q623.3 56.7 622.3 57.1Q621.3 57.5 620.6 57Q620 56.5 619.2 55.2Q616.3 49.6 612.3 47.3Q608.2 44.9 604 44.9ZM713.5 72.2Q713.5 75.6 711.6 79.1Q709.7 82.6 706.1 85.5Q702.5 88.5 697.4 90.3Q692.3 92.1 685.7 92.1Q674.9 92.1 667 87.3Q659.1 82.5 654.8 74.1Q650.6 65.8 650.6 54.9Q650.6 46.7 653.1 39.8Q655.6 32.9 660.2 27.8Q664.8 22.6 670.9 19.8Q677.1 17 684.4 17Q689.7 17 693 18.1Q696.4 19.2 698.3 20.3Q700.1 21.4 701.1 21.4Q702.3 21.4 702.8 20.5Q703.4 19.5 703.9 18.6Q704.4 17.7 705.7 17.7Q706.4 17.7 706.9 18.1Q707.4 18.6 707.7 19.7L713.2 37.1Q713.5 38.1 713 38.9Q712.6 39.6 711.5 39.8Q710.6 39.9 709.8 39.5Q709.1 39.2 708.6 38.1Q705.8 32.1 702.3 28.4Q698.9 24.7 694.8 23Q690.6 21.3 685.6 21.3Q680.7 21.3 676.5 23.5Q672.2 25.7 669.1 29.8Q666 33.8 664.3 39.5Q662.6 45.2 662.6 52.1Q662.6 62.7 666.1 70.1Q669.5 77.5 675.5 81.4Q681.5 85.3 689.1 85.3Q696.7 85.3 702 81.8Q707.3 78.4 710 72.2Q710.5 71.2 711.1 70.9Q711.6 70.5 712.3 70.6Q712.9 70.7 713.2 71.1Q713.5 71.5 713.5 72.2ZM744 41.2Q751.5 41.2 757.2 44.4Q763 47.6 766.2 53.3Q769.5 58.9 769.5 66.3Q769.5 73.6 766.2 79.2Q762.9 84.9 757.1 88.1Q751.3 91.4 743.6 91.4Q736.2 91.4 730.5 88.2Q724.7 85 721.5 79.3Q718.2 73.6 718.2 66.2Q718.2 58.9 721.5 53.3Q724.8 47.7 730.6 44.4Q736.4 41.2 744 41.2ZM747.6 87Q751.9 86.4 754.5 83.5Q757.2 80.7 758.1 75.8Q759 70.9 757.9 64.3Q756.8 57.6 754.2 53.2Q751.7 48.8 748.1 46.9Q744.5 44.9 740.1 45.5Q735.8 46.2 733.1 49Q730.5 51.9 729.6 56.8Q728.7 61.7 729.8 68.3Q730.9 74.9 733.4 79.4Q736 83.8 739.6 85.7Q743.2 87.7 747.6 87ZM812.2 81.9 812 81.5V24.7Q812 23.6 811.6 23Q811.2 22.5 810.3 22.4L806.9 22.3Q805.9 22.1 805.6 21.8Q805.2 21.4 805.2 20.8Q805.2 20.1 805.7 19.7Q806.1 19.3 807.2 18.9L815.7 15.9Q817.3 15.3 818.3 15.1Q819.3 14.8 820.2 14.8Q821.4 14.8 822.1 15.5Q822.7 16.3 822.7 17.5V83.2Q822.7 84.6 823.2 85.3Q823.7 86 824.8 86.2L827.1 86.7Q828 87 828.4 87.4Q828.8 87.9 828.8 88.5Q828.8 89.3 828.3 89.8Q827.7 90.2 826.5 90.2H817.3Q815 90.2 813.6 88.9Q812.2 87.6 812.2 85.1ZM774.8 67.4Q774.8 59.3 777.9 53.4Q781.1 47.5 786.5 44.3Q791.9 41.2 798.5 41.2Q804.6 41.2 809.4 44.1Q814.1 47.1 817 52.7L814.5 55.2Q811.9 50.6 808.2 48.2Q804.5 45.8 800.3 45.8Q796.3 45.8 793 48Q789.8 50.2 787.9 54.8Q786.1 59.3 786.1 66.1Q786.1 72.6 787.9 77Q789.6 81.4 792.8 83.6Q795.9 85.8 799.9 85.8Q804.1 85.8 807.7 83.4Q811.4 81 814.4 76.2L816.1 78.9Q812.2 84.8 807 88.1Q801.8 91.4 795.7 91.4Q789.6 91.4 784.9 88.3Q780.2 85.3 777.5 79.8Q774.8 74.4 774.8 67.4ZM878.4 60.4Q878.4 62.7 877 63.9Q875.7 65.2 873 65.2H840.3V61.9H864.9Q867.4 61.9 867.4 59.7Q867.4 52.8 864.5 49Q861.5 45.2 856.5 45.2Q852.7 45.2 849.7 47.4Q846.8 49.6 845.1 53.6Q843.4 57.7 843.4 63.2Q843.4 73.4 848.3 78.7Q853.2 83.9 861 83.9Q866.1 83.9 869.8 81.6Q873.6 79.3 875.1 75.5Q875.8 74.7 876.2 74.4Q876.6 74.1 877.1 74.1Q877.8 74.1 878.1 74.7Q878.5 75.3 878.4 76.1Q878.1 80.3 875.4 83.8Q872.6 87.3 868.1 89.3Q863.5 91.4 857.7 91.4Q850.6 91.4 845.1 88.4Q839.6 85.4 836.5 79.9Q833.5 74.5 833.5 67.1Q833.5 59.7 836.5 53.8Q839.4 47.9 844.9 44.6Q850.4 41.2 858 41.2Q864.3 41.2 868.8 43.6Q873.4 46.1 875.9 50.4Q878.4 54.7 878.4 60.4Z";

function rgb(hex: string): number[] {
  return [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255);
}

const clamp01 = (v: number) => Math.min(1, Math.max(0, v));
const mix = (a: number, b: number, t: number) => a + (b - a) * t;
/** How far something that slows down as it goes has got after `age` frames, 0 to 1. */
const settle = (age: number, tau: number) => 1 - Math.exp(-Math.max(0, age) / tau);
/** The same number from 0 to 1 for the same `n`, so every start-up draws the same cloud. */
const rand = (n: number) => {
  const x = Math.sin((n + SEED * 97.13) * 127.1 + 311.7) * 43758.5453;
  return x - Math.floor(x);
};

function bezier(x1: number, y1: number, x2: number, y2: number): (x: number) => number {
  const cx = 3 * x1, bx = 3 * (x2 - x1) - cx, ax = 1 - cx - bx;
  const cy = 3 * y1, by = 3 * (y2 - y1) - cy, ay = 1 - cy - by;
  return (x) => {
    if (x <= 0 || x >= 1) return clamp01(x);
    let t = x;
    for (let i = 0; i < 8; i++) {
      const miss = ((ax * t + bx) * t + cx) * t - x;
      const slope = (3 * ax * t + 2 * bx) * t + cx;
      if (Math.abs(miss) < 1e-6 || Math.abs(slope) < 1e-6) break;
      t -= miss / slope;
    }
    return ((ay * t + by) * t + cy) * t;
  };
}
const easeInOut = bezier(0.65, 0, 0.35, 1);
const easeOut = bezier(0.22, 1, 0.36, 1);

/** The cloud `age` frames after the drop landed, as soft round dabs of ink that the shaders turn
 *  into a cloud. `add` takes each one's middle, radius, opacity and whether it has the accent. */
function bloom(age: number, add: (x: number, y: number, r: number, opacity: number, accent?: boolean) => void): void {
  if (age < 0) return;
  const sinkAt = (a: number) => DROP_Y + SINK * H * settle(a, 24);
  const ringAt = (a: number) => (8 + 290 * settle(a, 34)) * U;
  const cx = DROP_X + 16 * U * settle(age, 40);
  const cy = sinkAt(age);
  const ring = ringAt(age);
  const lobe = (6 + 118 * settle(age, 30)) * U;
  const dilute = Math.min(1, 0.55 + 16 / (8 + age));
  const turn = 2.8 * settle(age, 26) + 0.005 * age;

  // The two lobes it curls into, one to each side.
  for (const side of [-1, 1]) {
    const lx = cx + side * ring * (1 + side * 0.06);
    const ly = cy - side * 14 * U * settle(age, 30);
    const lr = lobe * (1 - side * 0.1);
    for (let j = 0; j < 36; j++) {
      const k = side * 1000 + j;
      const edge = j >= 12;
      const rho = lr * (edge ? 0.62 + 0.38 * rand(k) : 0.5 * Math.sqrt(rand(k)));
      const phi = rand(k + 0.5) * Math.PI * 2 - side * turn * (1.35 - rho / lr);
      const r = lr * (edge ? 0.22 + 0.22 * rand(k + 0.25) : 0.45 + 0.2 * rand(k + 0.25));
      add(lx + Math.cos(phi) * rho, ly + Math.sin(phi) * rho * 0.8, r, (edge ? 0.34 : 0.3) * dilute, j % 5 === 1 && rho < lr * 0.7);
    }
  }
  // The ring that joins them.
  for (let j = 0; j < 14; j++) {
    const th = (j / 14) * Math.PI * 2 + rand(300 + j) * 0.3;
    add(cx + Math.cos(th) * ring * 0.9, cy + Math.sin(th) * ring * 0.13 + lobe * 0.12, lobe * (0.22 + 0.12 * rand(320 + j)), 0.2 * dilute, j % 7 === 2);
  }
  // The stem, from where the drop landed.
  for (let j = 0; j < 20; j++) {
    const f = j / 19;
    const sway = Math.sin(f * 4.5 + rand(400) * 6 + age * 0.018) * 12 * U * f;
    add(DROP_X + sway + (rand(410 + j) - 0.5) * 5 * U, DROP_Y + (cy - DROP_Y) * (0.02 + 0.88 * f), (4 + 9 * f + 7 * settle(age, 60)) * U, 0.32 * (1 - f * 0.3) * Math.min(1, age / 4));
  }
  // The tendrils that sink from each lobe, four a side, each with its own head.
  for (const side of [-1, 1]) {
    for (let m = 0; m < 4; m++) {
      const k = 5000 + side * 500 + m * 37;
      const born = 16 + m * 7 + rand(k) * 6;
      const la = age - born;
      if (la <= 0) continue;
      const sx = cx + side * (ringAt(born) + (m - 1.2) * 26 * U);
      const sy = sinkAt(born) + lobe * 0.4;
      const angle = ((90 - side * (8 + m * 22 + rand(k + 1) * 12)) * Math.PI) / 180;
      const reach = (130 + 120 * rand(k + 2)) * U * (m === 3 ? 0.6 : 1) * settle(la, 24);
      const grow = Math.min(1, la / 24);
      const curve = (rand(k + 3) - 0.5) * 0.6;
      let hx = sx, hy = sy;
      for (let q = 1; q <= 8; q++) {
        const f = q / 8;
        hx = sx + Math.cos(angle + curve * f) * reach * f;
        hy = sy + Math.sin(angle + curve * f) * reach * f;
        add(hx, hy, (4 + 10 * f * grow) * U, 0.24 * Math.min(1, la / 6));
      }
      const head = (8 + 22 * grow) * U;
      for (let q = 0; q < 6; q++) {
        const th = (q / 6) * Math.PI * 2 + rand(k + 10 + q) + la * 0.02 * side;
        add(hx + Math.cos(th) * head * 0.75, hy + Math.sin(th) * head * 0.45, head * (0.4 + 0.3 * rand(k + 20 + q)), 0.28 * Math.min(1, la / 8), m === 1 && q < 2);
      }
    }
  }
  // The thin wash around it all.
  for (let j = 0; j < 12; j++) {
    const th = rand(700 + j) * Math.PI * 2;
    const spread = (60 + 260 * rand(710 + j)) * U * settle(age, 50);
    add(cx + Math.cos(th) * spread * 1.4, cy + Math.sin(th) * spread * 0.55 - 10 * U, (30 + 90 * settle(age, 45) + 40 * rand(720 + j)) * U, 0.08 * Math.min(1, age / 10));
  }
}

/** feTurbulence's noise for a seed, as the Filter Effects spec generates it: for each corner of
 *  its 256×256 lattice, the gradients of the two channels asked for (R 0, G 1, B 2, A 3). */
function lattice(seed: number, first: number, second: number): Float32Array {
  let s = seed;
  const next = () => {
    s = 16807 * (s % 127773) - 2836 * Math.floor(s / 127773);
    if (s <= 0) s += 2147483647;
    return s;
  };
  const gradients: number[][][] = [0, 1, 2, 3].map(() =>
    Array.from({ length: 256 }, () => {
      const x = (next() % 512) - 256;
      const y = (next() % 512) - 256;
      const length = Math.hypot(x, y) || 1;
      return [x / length, y / length];
    }),
  );
  const order = Array.from({ length: 256 }, (_, i) => i);
  for (let i = 255; i > 0; i--) {
    const j = next() % 256;
    [order[i], order[j]] = [order[j], order[i]];
  }
  const out = new Float32Array(256 * 256 * 4);
  for (let y = 0; y < 256; y++) {
    for (let x = 0; x < 256; x++) {
      const corner = order[(order[x] + y) & 255];
      const at = (y * 256 + x) * 4;
      const a = gradients[first][corner], b = gradients[second][corner];
      out[at] = a[0];
      out[at + 1] = a[1];
      out[at + 2] = b[0];
      out[at + 3] = b[1];
    }
  }
  return out;
}

type Vec4 = [x: number, y: number, width: number, height: number];
type Uniform = number | number[] | WebGLTexture;
interface Target { texture: WebGLTexture; buffer: WebGLFramebuffer; width: number; height: number }

function gpu(canvas: OffscreenCanvas): WebGL2RenderingContext {
  const gl = canvas.getContext("webgl2", {
    alpha: true, premultipliedAlpha: true, antialias: false, depth: false, stencil: false,
    // No powerPreference: asking for the powerful GPU wakes it up on a laptop with two, which takes
    // longer than any GPU needs to draw this.
    // Drawn by the processor it would be a slide show: better the logo.
    failIfMajorPerformanceCaveat: true,
  });
  if (!gl) throw new Error("no GPU to draw with");
  return gl;
}

/** The few WebGL calls the scene needs. */
function painter(gl: WebGL2RenderingContext) {
  // Half floats where the GPU can draw on them: with 8 bits the currents move the ink in steps.
  const fine = !!gl.getExtension("EXT_color_buffer_float");
  const [internal, type] = fine ? [gl.RGBA16F, gl.HALF_FLOAT] : [gl.RGBA8, gl.UNSIGNED_BYTE];
  // Without a vertex array WebGL2 draws nothing; the covering ones read no attributes.
  const empty = gl.createVertexArray();

  function texture(filter: number): WebGLTexture {
    const t = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, t);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, filter);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, filter);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    return t;
  }

  return {
    /** The same area at `scale` pixels a unit, to draw on. */
    target(area: Vec4, scale: number): Target {
      const width = Math.max(1, Math.round(area[2] * scale));
      const height = Math.max(1, Math.round(area[3] * scale));
      const t = texture(gl.LINEAR);
      gl.texImage2D(gl.TEXTURE_2D, 0, internal, width, height, 0, gl.RGBA, type, null);
      const buffer = gl.createFramebuffer();
      gl.bindFramebuffer(gl.FRAMEBUFFER, buffer);
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, t, 0);
      if (gl.checkFramebufferStatus(gl.FRAMEBUFFER) !== gl.FRAMEBUFFER_COMPLETE) throw new Error("the GPU can't draw on this texture");
      return { texture: t, buffer, width, height };
    },
    noise(data: Float32Array): WebGLTexture {
      const t = texture(gl.NEAREST);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA16F, 256, 256, 0, gl.RGBA, gl.FLOAT, data);
      return t;
    },
    image(): WebGLTexture {
      return texture(gl.LINEAR);
    },
    fill(t: WebGLTexture, picture: OffscreenCanvas): void {
      gl.bindTexture(gl.TEXTURE_2D, t);
      gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, picture);
      gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
    },
    /** A shader that draws on a target (or on the canvas), given its uniforms. It is checked the
     *  first time it draws: asking before would have them prepared one after another. */
    shader(fragment: string, vertex = COVER) {
      const program = gl.createProgram();
      for (const [kind, source] of [[gl.VERTEX_SHADER, vertex], [gl.FRAGMENT_SHADER, fragment]] as const) {
        const shader = gl.createShader(kind)!;
        gl.shaderSource(shader, source);
        gl.compileShader(shader);
        gl.attachShader(program, shader);
      }
      gl.linkProgram(program);
      let checked = false;
      const check = () => {
        checked = true;
        if (gl.getProgramParameter(program, gl.LINK_STATUS)) return;
        const logs = (gl.getAttachedShaders(program) ?? []).map((s) => gl.getShaderInfoLog(s));
        throw new Error(`a shader doesn't compile: ${[gl.getProgramInfoLog(program), ...logs].filter(Boolean).join(" ")}`);
      };
      const places = new Map<string, WebGLUniformLocation | null>();
      return (to: Target | null, uniforms: Record<string, Uniform>, draw = () => gl.drawArrays(gl.TRIANGLES, 0, 3)): void => {
        if (!checked) check();
        gl.useProgram(program);
        gl.bindFramebuffer(gl.FRAMEBUFFER, to?.buffer ?? null);
        gl.viewport(0, 0, to?.width ?? gl.canvas.width, to?.height ?? gl.canvas.height);
        gl.bindVertexArray(empty);
        let unit = 0;
        for (const [name, value] of Object.entries(uniforms)) {
          if (!places.has(name)) places.set(name, gl.getUniformLocation(program, name));
          const place = places.get(name)!;
          if (typeof value === "number") gl.uniform1f(place, value);
          else if (!Array.isArray(value)) {
            gl.activeTexture(gl.TEXTURE0 + unit);
            gl.bindTexture(gl.TEXTURE_2D, value);
            gl.uniform1i(place, unit++);
          } else if (value.length === 2) gl.uniform2fv(place, value);
          else if (value.length === 4) gl.uniform4fv(place, value);
          else gl.uniform3fv(place, value);
        }
        draw();
      };
    },
    free(t: Target): void {
      gl.deleteFramebuffer(t.buffer);
      gl.deleteTexture(t.texture);
    },
  };
}

/** The scene on a canvas: `resize` it to the window, then `draw` any of its frames. */
export function inkScene(canvas: OffscreenCanvas, night: boolean) {
  const ink = night ? NIGHT : DAY;
  const gl = gpu(canvas);
  gl.getExtension("KHR_parallel_shader_compile");
  const paint = painter(gl);
  const shaders = {
    dabs: paint.shader(DABS, DABS_VERTEX),
    currents: paint.shader(CURRENTS),
    swirl: paint.shader(SWIRL),
    blur: paint.shader(BLUR),
    cloud: paint.shader(CLOUD),
    scatter: paint.shader(SCATTER),
    picture: paint.shader(PICTURE, PICTURE_VERTEX),
  };
  const noise = {
    redA: paint.noise(lattice(SEED, 0, 3)),
    greenA: paint.noise(lattice(SEED, 1, 3)),
    redB: paint.noise(lattice(SEED + 17, 0, 3)),
    greenB: paint.noise(lattice(SEED + 17, 1, 3)),
    fineA: paint.noise(lattice(SEED + 41, 0, 3)),
    fineB: paint.noise(lattice(SEED + 59, 0, 3)),
    scatter: paint.noise(lattice(SEED + 5, 0, 1)),
  };

  /** x, y, radius, and the opacities of the cloud's and the accent's, one after another. */
  const dabs = new Float32Array(400 * 5);
  const dabsArray = gl.createVertexArray();
  const dabsBuffer = gl.createBuffer();
  gl.bindVertexArray(dabsArray);
  gl.bindBuffer(gl.ARRAY_BUFFER, dabsBuffer);
  gl.bufferData(gl.ARRAY_BUFFER, dabs.byteLength, gl.DYNAMIC_DRAW);
  for (const [place, size, offset] of [[0, 3, 0], [1, 2, 12]]) {
    gl.enableVertexAttribArray(place);
    gl.vertexAttribPointer(place, size, gl.FLOAT, false, 20, offset);
    gl.vertexAttribDivisor(place, 1);
  }

  const namePicture = paint.image();
  const dropPicture = paint.image();
  const sketch = new OffscreenCanvas(1, 1);
  const pen = sketch.getContext("2d")!;

  /** Pixels of the canvas for each unit of the scene, and where the scene's corner is on it. */
  let scale = 1;
  let left = 0;
  let top = 0;
  /** The part of the scene the window shows, and the same with its margin. */
  let view: Vec4 = [0, 0, W, H];
  let area: Vec4 = [0, 0, W, H];
  /** Where the name's picture goes on the canvas, in whole pixels so it comes out sharp. */
  let nameSpot: Vec4 = [0, 0, 1, 1];
  let targets: Record<"dabs" | "soft" | "spare" | "currents" | "cloud" | "name" | "nameSpare", Target> | null = null;

  function resize(width: number, height: number, ratio: number): void {
    canvas.width = Math.max(1, Math.round(width * ratio));
    canvas.height = Math.max(1, Math.round(height * ratio));
    scale = Math.min(canvas.width / W, canvas.height / H);
    left = (canvas.width - W * scale) / 2;
    top = (canvas.height - H * scale) / 2;
    view = [-left / scale, -top / scale, canvas.width / scale, canvas.height / scale];
    area = [view[0] - MARGIN, view[1] - MARGIN, view[2] + 2 * MARGIN, view[3] + 2 * MARGIN];
    nameSpot = [
      Math.floor(left + (400 - NAME_MARGIN.x) * scale),
      Math.floor(top + (NAME_TOP - NAME_MARGIN.y) * scale),
      Math.ceil((480 + 2 * NAME_MARGIN.x) * scale),
      Math.ceil((NAME_H + 2 * NAME_MARGIN.y) * scale),
    ];

    for (const t of Object.values(targets ?? {})) paint.free(t);
    targets = {
      dabs: paint.target(area, DABS_SCALE),
      soft: paint.target(area, DABS_SCALE),
      spare: paint.target(area, DABS_SCALE),
      currents: paint.target(area, CURRENTS_SCALE),
      cloud: paint.target(view, Math.min(scale, CLOUD_SCALE)),
      name: paint.target(nameSpot, 1),
      nameSpare: paint.target(nameSpot, 1),
    };

    [sketch.width, sketch.height] = [nameSpot[2], nameSpot[3]];
    pen.setTransform(scale, 0, 0, scale, left - nameSpot[0], top + NAME_TOP * scale - nameSpot[1]);
    pen.fillStyle = ink.name;
    pen.fill(new Path2D(NAME_PATH));
    paint.fill(namePicture, sketch);
  }

  /** An image over what the canvas already has. */
  function put(image: WebGLTexture, spot: Vec4, opacity: number): void {
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    shaders.picture(null, { image, spot, canvas: [canvas.width, canvas.height], opacity }, () => gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4));
    gl.disable(gl.BLEND);
  }

  function drawDrop(t: number): void {
    const fall = t / LANDS_AT;
    const stretch = fall * 2;
    const tip = -(13 + stretch * 6);
    const size = 1.45 * U * scale;
    const x = left + DROP_X * scale;
    // From the window's top edge, which is above the scene's in a tall window.
    const y = top + mix(view[1] + 10 * U, DROP_Y, Math.pow(fall, 1.7)) * scale;
    const spot: Vec4 = [Math.floor(x - 9 * size), Math.floor(y - 64 * size), Math.ceil(18 * size), Math.ceil(76 * size)];
    [sketch.width, sketch.height] = [spot[2], spot[3]];
    pen.setTransform(size, 0, 0, size, x - spot[0], y - spot[1]);
    pen.fillStyle = ink.drop;
    for (const far of [3, 2, 1]) {
      pen.globalAlpha = 0.07 * (4 - far) * fall;
      pen.beginPath();
      pen.ellipse(0, -far * stretch * 8, 5, 6 + stretch * 3, 0, 0, Math.PI * 2);
      pen.fill();
    }
    pen.globalAlpha = 1;
    pen.fill(new Path2D(`M0 ${tip}C2 -6 6.5 -2 6.5 2.5A6.5 6.5 0 0 1 -6.5 2.5C-6.5 -2 -2 -6 0 ${tip}Z`));
    paint.fill(dropPicture, sketch);
    put(dropPicture, spot, 1);
  }

  function blur(from: Target, spare: Target, to: Target, sigma: number): void {
    shaders.blur(spare, { image: from.texture, axis: [1 / from.width, 0], sigma });
    shaders.blur(to, { image: spare.texture, axis: [0, 1 / spare.height], sigma });
  }

  function drawCloud(t: number, { dabs: drawn, soft, spare, currents, cloud }: NonNullable<typeof targets>): void {
    const age = t - LANDS_AT;
    const thin = easeInOut(clamp01((t - RESOLVE_AT + 8) / 58));
    const warp = (60 + 40 * settle(age, 40)) * U;

    let count = 0;
    bloom(age, (x, y, r, opacity, accent) => {
      dabs.set([x, y, r, Math.min(1, opacity * 1.7), accent ? Math.min(1, opacity * 1.25) : 0], count++ * 5);
    });
    shaders.dabs(drawn, { area }, () => {
      gl.clearColor(0, 0, 0, 0);
      gl.clear(gl.COLOR_BUFFER_BIT);
      gl.bindVertexArray(dabsArray);
      gl.bindBuffer(gl.ARRAY_BUFFER, dabsBuffer);
      gl.bufferSubData(gl.ARRAY_BUFFER, 0, dabs, 0, count * 5);
      // Each channel piles up on its own, as translucent layers do.
      gl.enable(gl.BLEND);
      gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_COLOR);
      gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, count);
      gl.disable(gl.BLEND);
    });
    shaders.currents(currents, {
      redA: noise.redA, greenA: noise.greenA, redB: noise.redB, greenB: noise.greenB, area,
      freq: (0.0058 - 0.0016 * settle(age, 70)) / U,
      share: 0.5 + 0.5 * Math.sin(t / 26),
    });
    shaders.swirl(soft, { image: drawn.texture, currents: currents.texture, area, warp });
    blur(soft, spare, soft, (3 + 3 * settle(age, 60) + thin * 5) * U * DABS_SCALE);
    shaders.cloud(cloud, {
      dabs: soft.texture, currents: currents.texture, fineA: noise.fineA, fineB: noise.fineB, area, view, warp,
      freq: (0.009 - 0.002 * settle(age, 70)) / U,
      share: 0.5 + 0.5 * Math.cos(t / 33),
      fray: (26 + 14 * settle(age, 40)) * U,
      strength: 1 - thin * 0.6,
      "shades[0]": ink.bloom.flatMap((color, i) => color.map((v, ch) => mix(v, ink.thinned[i][ch], thin))),
      accent: ink.accent,
    });
    put(cloud.texture, [0, 0, canvas.width, canvas.height], 1);
  }

  function drawName(t: number, { name, nameSpare }: NonNullable<typeof targets>): void {
    const resolve = easeOut(clamp01((t - RESOLVE_AT) / (RESOLVED_AT - RESOLVE_AT)));
    if (resolve === 0) return;
    if (resolve < 1) {
      shaders.scatter(name, {
        image: namePicture,
        lattice: noise.scatter,
        // The noise is laid from the name's own corner, not the scene's.
        area: [(nameSpot[0] - left) / scale, (nameSpot[1] - top) / scale - NAME_TOP, nameSpot[2] / scale, nameSpot[3] / scale],
        freq: 0.014 / U,
        far: (1 - resolve) * 110 * U,
      });
      blur(name, nameSpare, name, Math.pow(1 - resolve, 1.5) * 10 * U * scale);
    }
    // It grows the last hundredth into place, from its middle.
    const size = 0.985 + resolve * 0.015;
    const middle = [left + (W / 2) * scale, top + (NAME_TOP + NAME_H / 2) * scale];
    put(
      resolve < 1 ? name.texture : namePicture,
      [middle[0] + (nameSpot[0] - middle[0]) * size, middle[1] + (nameSpot[1] - middle[1]) * size, nameSpot[2] * size, nameSpot[3] * size],
      resolve < 0.3 ? (resolve / 0.3) * 0.75 : mix(0.75, 1, (resolve - 0.3) / 0.7),
    );
  }

  function clear(): void {
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT);
  }

  function draw(t: number): void {
    if (!targets) return;
    clear();
    if (t >= LANDS_AT) drawCloud(t, targets);
    if (t <= LANDS_AT) drawDrop(t);
    drawName(t, targets);
  }

  return {
    resize,
    draw,
    /** The GPU finishes preparing its shaders the first time they draw, which would be seen as a
     *  hitch when the ink spreads: every one draws now, and nothing of it reaches the window. */
    warmUp(): void {
      draw(LANDS_AT);
      draw(WARM_UP_FRAME);
      gl.finish();
      clear();
    },
  };
}
