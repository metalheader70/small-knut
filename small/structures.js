// 사진에서 확인한 시설물. 좌표는 동쪽·북쪽 거리, 높이는 DSM 표고다.
export async function buildStructures(ctx) {
  const { THREE, scene, ground, getJSON, loadTex, groundMats, roofMats, tintedMats,
    seasonal, shadowReceivers, groups, meta, HALF, clamp } = ctx;
  const items = await getJSON('structures.json');
  const group = new THREE.Group(), tops = new Map(), sides = [], edges = [], handrails = [];
  const tile = meta.ground.tile_m, nt = meta.ground.tiles;
  const index = x => clamp(Math.floor((x + HALF) / tile), 0, nt - 1);
  const vertex = p => [p[0], p[2], -p[1]];
  function triangles(points, positions) {
    for (let i = 1; i + 1 < points.length; i++)
      for (const p of [points[0], points[i], points[i + 1]]) positions.push(...vertex(p));
  }
  // 타일 경계에서 면을 잘라 양쪽 지면 그림을 각각 입힌다.
  function clip(points, axis, bound, sign) {
    const result = [];
    for (let i = 0; i < points.length; i++) {
      const a = points[i], b = points[(i + 1) % points.length];
      const da = (a[axis] - bound) * sign, db = (b[axis] - bound) * sign;
      if (da >= 0) result.push(a);
      if ((da > 0 && db < 0) || (da < 0 && db > 0))
        result.push(a.map((v, j) => v + (b[j] - v) * da / (da - db)));
    }
    return result;
  }
  function roof(points, tex) {
    const es = points.map(p => p[0]), ns = points.map(p => -p[1]);
    for (let c = index(Math.min(...es)); c <= index(Math.max(...es)); c++)
      for (let r = index(Math.min(...ns)); r <= index(Math.max(...ns)); r++) {
        const x = c * tile - HALF, n = HALF - r * tile;
        let face = clip(clip(points, 0, x, 1), 0, x + tile, -1);
        face = clip(clip(face, 1, n, -1), 1, n - tile, 1);
        if (face.length < 3) continue;
        const key = tex?.file || r + '_' + c;
        if (!tops.has(key)) tops.set(key, { r, c, tex, pos: [] });
        // 윗면을 위에서 볼 때 앞면이 되게 한다.
        const area = face.reduce((s, p, i) => {
          const q = face[(i + 1) % face.length];
          return s + p[0] * q[1] - p[1] * q[0];
        }, 0);
        triangles(area < 0 ? face.reverse() : face, tops.get(key).pos);
      }
  }
  function edge(a, b) { edges.push(...vertex(a), ...vertex(b)); }
  function slab(ring, top, base, outline = true, tex) {
    const high = ring.map(p => [...p, top]), low = ring.map(p => [...p, base]);
    roof(high, tex);
    for (let i = 0; i < 4; i++) {
      const j = (i + 1) % 4;
      triangles([high[i], high[j], low[j], low[i]], sides);
      if (outline) edge(high[i], high[j]);
    }
  }
  function mix(a, b, t) { return a.map((v, i) => v + (b[i] - v) * t); }
  function distance(a, b) { return Math.hypot(a[0] - b[0], a[1] - b[1]); }
  for (const o of items) {
    if (o.steps) {
      for (const s of o.steps)
        slab(s.ring, s.top, Math.min(s.top - .6, ...s.ring.map(p => ground(...p) - .1)));
      continue;
    }
    if (o.kind === 'light_tower') {
      const [e, n] = o.center, h = o.top - o.base;
      const mast = new THREE.Mesh(new THREE.CylinderGeometry(.23, .46, h, 8),
        new THREE.MeshLambertMaterial({ color: 0xaaaaa3 }));
      mast.position.set(e, o.base + h / 2, -n); mast.castShadow = true; group.add(mast);
      slab([[e-1,n-.35],[e+1,n-.35],[e+1,n+.35],[e-1,n+.35]],o.top,o.top-.55);
      continue;
    }
    if (o.kind === 'solar_canopy') continue;      // 주차장 차양은 scene.js buildCanopies 가 canopies.json 으로 그림
    let [a,b,c,d] = o.ring;
    if (distance(a,b) < distance(b,c)) [a,b,c,d] = [b,c,d,a];
    if (o.kind === 'greenhouse') {
      let prev;
      for (let i = 0; i <= 12; i++) {
        const angle = Math.PI * i / 12, t = (1 - Math.cos(angle)) / 2;
        const z = o.base + (o.top - o.base) * Math.sin(angle);
        const row = [[...mix(a,d,t), z], [...mix(b,c,t), z]];
        if (prev) {
          roof([prev[0],prev[1],row[1],row[0]]);
          for (let k = 0; k < 2; k++)
            triangles([prev[k],row[k],[row[k][0],row[k][1],o.base],[prev[k][0],prev[k][1],o.base]],sides);
          edge(prev[0],row[0]); edge(prev[1],row[1]);
        }
        prev = row;
      }
    } else if (o.kind === 'retaining_wall') slab(o.ring,o.top,o.base);
    else {
      const walkway = o.kind === 'walkway';
      slab(o.ring,o.top,o.top-(walkway ? .65 : .28),true,o.tex);
      if (walkway) for (const [p,q] of [[a,b],[d,c]]) {
        // 현장 사진에서 보이는 양쪽 난간. 간격과 높이는 화면용 근삿값이다.
        for (const h of [.5,1.05]) handrails.push(...vertex([...p,o.top+h]),...vertex([...q,o.top+h]));
        const spans = Math.ceil(distance(p,q)/1.8);
        for (let j=0;j<=spans;j++) {
          const foot = mix(p,q,j/spans);
          handrails.push(...vertex([...foot,o.top]),...vertex([...foot,o.top+1.05]));
        }
      }
      // 연결 통로는 양끝에서 받친다. 차양은 긴 변을 따라 기둥을 놓는다.
      const count = walkway ? 2 : Math.ceil(distance(a,b)/6)+1;
      for (let j=0; j<count; j++) for (const t of [.12,.88]) {
        const [e,n] = mix(mix(a,d,t),mix(b,c,t),.04+.92*j/(count-1));
        const w = walkway ? .27 : .12;
        slab([[e-w,n-w],[e+w,n-w],[e+w,n+w],[e-w,n+w]],o.top-.2,ground(e,n),false);
      }
    }
  }
  function mesh(pos, mat, uv) {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos,3));
    if (uv) g.setAttribute('uv',new THREE.Float32BufferAttribute(uv,2));
    g.computeVertexNormals();
    const m = new THREE.Mesh(g,mat); m.receiveShadow = true; m.castShadow = true;
    shadowReceivers.push(m); group.add(m);
  }
  for (const [key, {r,c,tex,pos}] of tops) {
    const uv=[];
    let map;
    if (tex) {
      try { map = await loadTex(tex.file); } catch (error) { console.warn('보행교 상판 그림을 불러오지 못함', tex.file, error); }
    }
    if (map) {
      const mat=seasonal(new THREE.MeshLambertMaterial({map}),false);
      tintedMats.push(mat);
      for (let i=0;i<pos.length;i+=3) uv.push((pos[i]-tex.e0)/(tex.e1-tex.e0),(tex.n1+pos[i+2])/(tex.n1-tex.n0));
      mesh(pos,mat,uv);
      continue;
    }
    const tileKey = r+'_'+c;
    if (!roofMats[tileKey]) {
      roofMats[tileKey] = seasonal(new THREE.MeshLambertMaterial({map:groundMats[r][c].map}),false);
      tintedMats.push(roofMats[tileKey]);
    }
    for (let i=0;i<pos.length;i+=3) uv.push((pos[i]+HALF)/tile-c,(HALF+pos[i+2])/tile-r);
    mesh(pos, roofMats[tileKey], uv);
  }
  mesh(sides,new THREE.MeshLambertMaterial({color:0xa59c90,side:THREE.DoubleSide}));
  if (handrails.length) {
    const railGeometry = new THREE.BufferGeometry();
    railGeometry.setAttribute('position',new THREE.Float32BufferAttribute(handrails,3));
    group.add(new THREE.LineSegments(railGeometry,new THREE.LineBasicMaterial({color:0x625950})));
  }
  const lines = new THREE.BufferGeometry();
  lines.setAttribute('position',new THREE.Float32BufferAttribute(edges,3));
  groups.outlines.add(new THREE.LineSegments(lines,new THREE.LineBasicMaterial({color:0x3b2c24})));
  scene.add(group); groups.structures = group;
}
