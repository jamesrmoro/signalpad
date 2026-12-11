'use strict';

// SmartSpectra returns 478 face landmarks in raw pixel coordinates. The layout
// follows the MediaPipe Face Mesh topology (468 mesh points + 10 iris points),
// so these indices are the standard ones. "Right"/"left" are the SUBJECT's
// right/left, not the image's.
const IDX = Object.freeze({
  rightEye: { outer: 33, inner: 133, top: [160, 158], bottom: [144, 153], lid: 159 },
  leftEye: { outer: 263, inner: 362, top: [385, 387], bottom: [380, 373], lid: 386 },
  rightBrow: [70, 63, 105, 66, 107],
  leftBrow: [300, 293, 334, 296, 336],
  mouth: { top: 13, bottom: 14, left: 78, right: 308 },
  noseTip: 1,
  rightCheek: 234,
  leftCheek: 454,
});

const EXPECTED_POINTS = 468; // iris points (468..477) are optional for us

function dist(a, b) {
  return Math.hypot(a.x - b.x, a.y - b.y);
}

function rotate(p, origin, cos, sin) {
  const dx = p.x - origin.x;
  const dy = p.y - origin.y;
  return { x: origin.x + dx * cos - dy * sin, y: origin.y + dx * sin + dy * cos };
}

function eyeAspectRatio(pts, eye) {
  const vertical =
    dist(pts[eye.top[0]], pts[eye.bottom[0]]) + dist(pts[eye.top[1]], pts[eye.bottom[1]]);
  const horizontal = dist(pts[eye.outer], pts[eye.inner]);
  return horizontal > 0 ? vertical / (2 * horizontal) : 0;
}

function mean(points) {
  let x = 0;
  let y = 0;
  for (const p of points) {
    x += p.x;
    y += p.y;
  }
  return { x: x / points.length, y: y / points.length };
}

/**
 * Turn one landmark set into scale-free geometric features.
 * Every feature is normalized by face size, so distance to the camera does
 * not change the values much.
 *
 * @param {{x:number,y:number}[]} pts landmark points in pixels
 * @returns {null | {earR:number, earL:number, brow:number, mar:number, roll:number, yaw:number}}
 */
function computeGeometry(pts) {
  if (!Array.isArray(pts) || pts.length < EXPECTED_POINTS) return null;

  const rOuter = pts[IDX.rightEye.outer];
  const lOuter = pts[IDX.leftEye.outer];
  const iod = dist(rOuter, lOuter); // inter-ocular distance = face scale
  if (!(iod > 1)) return null;

  // Roll: angle of the line between the outer eye corners, in degrees.
  // In a non-mirrored camera image the subject's right eye is on the image's
  // left. Tilting the head toward the subject's right shoulder lowers that
  // eye, which makes roll negative.
  const rollRad = Math.atan2(lOuter.y - rOuter.y, lOuter.x - rOuter.x);
  const roll = (rollRad * 180) / Math.PI;

  // De-rotate before measuring vertical distances so head tilt does not look
  // like a raised eyebrow.
  const origin = pts[IDX.noseTip];
  const cos = Math.cos(-rollRad);
  const sin = Math.sin(-rollRad);
  const r = (i) => rotate(pts[i], origin, cos, sin);

  // Brow height is measured from the eye CORNERS, not the eyelid, so closing
  // the eyes never looks like raising the eyebrows.
  const browR = mean(IDX.rightBrow.map(r));
  const browL = mean(IDX.leftBrow.map(r));
  const eyeR = mean([r(IDX.rightEye.outer), r(IDX.rightEye.inner)]);
  const eyeL = mean([r(IDX.leftEye.outer), r(IDX.leftEye.inner)]);
  const brow = ((eyeR.y - browR.y) + (eyeL.y - browL.y)) / 2 / iod;

  const mouthW = dist(pts[IDX.mouth.left], pts[IDX.mouth.right]);
  const mar = mouthW > 0 ? dist(pts[IDX.mouth.top], pts[IDX.mouth.bottom]) / mouthW : 0;

  // Yaw: where the nose tip sits between the two cheek contour points.
  // 0 = centered, negative = turned toward the subject's right.
  const cr = r(IDX.rightCheek);
  const cl = r(IDX.leftCheek);
  const nose = r(IDX.noseTip);
  const span = cl.x - cr.x;
  const yaw = span !== 0 ? ((nose.x - cr.x) / span - 0.5) * 2 : 0;

  return {
    earR: eyeAspectRatio(pts, IDX.rightEye),
    earL: eyeAspectRatio(pts, IDX.leftEye),
    brow,
    mar,
    roll,
    yaw,
  };
}

module.exports = { IDX, computeGeometry, eyeAspectRatio, EXPECTED_POINTS };
