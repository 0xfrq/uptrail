import { Vector3, PerspectiveCamera, Group, Mesh, BoxGeometry, MeshBasicMaterial } from 'three'
// Three.js camera and solid geometry projected into the same Skia canvas as the typography.
const cam = new PerspectiveCamera(39, 1, 0.1, 100)
cam.position.set(6, 5.1, 7)
cam.lookAt(0, 0, 0)
cam.updateMatrixWorld(true)
const root = new Group()
function block(x, y, z, w, h, d, shades, layer) {
  const o = new Mesh(new BoxGeometry(w, h, d), new MeshBasicMaterial())
  o.position.set(x, y, z)
  o.userData = { y, shades, layer }
  root.add(o)
}
for (let i = 0; i < 3; i++) {
  const y = (i - 1) * 1.18
  block(
    0,
    y,
    0,
    3.85,
    0.58,
    3.85,
    i === 2 ? ['#3cce9f', '#8df2c9', '#5de4b3'] : ['#145358', '#338d89', '#23706f'],
    i,
  )
  block(0, y - 0.34, 0, 3.53, 0.11, 3.53, ['#0a373e', '#174345', '#0d464d'], i)
  for (let k = 0; k < 3; k++)
    block(
      -1.53 + 0.26 * k,
      y,
      1.929,
      0.13,
      0.1,
      0.026,
      ['#87eed9', '#ceffff', k === 0 ? '#ffce84' : '#a7ffed'],
      i,
    )
  for (let k = 0; k < 7; k++)
    block(1.93, y, -1.4 + 0.2 * k, 0.02, 0.26, 0.06, ['#0b3d41', '#0e3f49', '#115656'], i)
}
for (let i = -1; i <= 1; i++)
  block(i * 0.63, 1.515, 0, 0.34, 0.1, 1.6 - Math.abs(i) * 0.62, ['#14665f', '#0d605a', '#17746a'], 2)
export function stack(c, t, x, y, side, enter) {
  root.rotation.y = 0.22 * Math.sin(t * 0.87) - 0.06
  root.position.y = 0.13 * Math.sin(1.67 * t)
  for (const o of root.children)
    o.position.y = o.userData.y + (o.userData.layer - 1) * (0.16 * Math.sin(t * 2) + 2 * (1 - enter))
  root.updateMatrixWorld(true)
  const faces = []
  for (const o of root.children) {
    const g = o.geometry,
      v = g.attributes.position
    for (let j = 0; j < 6; j++) {
      const ps = [0, 1, 3, 2].map((k) =>
        new Vector3()
          .fromBufferAttribute(v, j * 4 + k)
          .applyMatrix4(o.matrixWorld)
          .project(cam),
      )
      const [a, b, d] = ps
      if ((b.x - a.x) * (d.y - a.y) - (b.y - a.y) * (d.x - a.x) > 0) continue
      const layer = o.userData.layer
      const detail = o.geometry.parameters.width < 1
      faces.push([
        ps,
        ps.reduce((s, p) => s + p.z, 0) - layer * 10 - (detail ? 5 : 0),
        o.userData.shades[Math.floor(j / 2)],
      ])
    }
  }
  faces.sort((a, b) => b[1] - a[1])
  c.save()
  c.translate(x, y)
  for (const [ps, , col] of faces) {
    c.beginPath()
    for (const p of ps) c.lineTo((p.x * side) / 2, (-p.y * side) / 2)
    c.closePath()
    c.fillStyle = col
    c.fill()
    c.strokeStyle = '#93fff939'
    c.lineWidth = 1.4
    c.stroke()
  }
  c.restore()
}
