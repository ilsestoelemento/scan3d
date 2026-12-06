import { $, toast, it, copyText } from './util.js';

const KEY = 'scan3d-ar-misure';
let saved = JSON.parse(localStorage.getItem(KEY) || '[]');
const persist = () => localStorage.setItem(KEY, JSON.stringify(saved));
const fmt = mm => mm < 1000 ? `${it(mm, mm < 100 ? 1 : 0)} mm` : `${it(mm / 10, 1)} cm`;

function renderSaved() {
  const ul = $('#arList'); ul.innerHTML = '';
  if (!saved.length) { ul.innerHTML = '<li style="color:var(--mu)">Nessuna misura AR.</li>'; return; }
  saved.forEach((m, i) => {
    const li = document.createElement('li');
    const inp = document.createElement('input'); inp.value = m.nome;
    inp.style.cssText = 'flex:1;background:transparent;border:0;border-bottom:1px dashed #444';
    inp.onchange = () => { m.nome = inp.value; persist(); };
    const v = document.createElement('span'); v.className = 'val'; v.textContent = fmt(m.mm);
    const del = document.createElement('button'); del.className = 'del'; del.textContent = '🗑';
    del.onclick = () => { saved.splice(i, 1); persist(); renderSaved(); };
    li.append(inp, v, del); ul.append(li);
  });
}

export async function initAR() {
  renderSaved();
  $('#arClear').onclick = () => { if (saved.length && confirm('Cancellare tutte le misure AR?')) { saved = []; persist(); renderSaved(); } };
  $('#arCopy').onclick = () => {
    if (!saved.length) { toast('Nessuna misura AR'); return; }
    copyText('Misure prese con il metro AR (tolleranza circa ±5 mm):\n' +
      saved.map(m => `- ${m.nome}: ${(+m.mm).toFixed(0)} mm`).join('\n'), false);
  };
  const st = $('#arStatus'), btn = $('#arStart');
  let ok = false;
  if (!isSecureContext) {
    st.textContent = "L'AR richiede HTTPS: apri l'app da https://ilsestoelemento.github.io/scan3d/";
  } else if (!navigator.xr) {
    st.textContent = 'WebXR non disponibile. Usa Chrome per Android aggiornato e installa “Google Play Services per AR”.';
  } else {
    ok = await navigator.xr.isSessionSupported('immersive-ar').catch(() => false);
    st.textContent = ok ? 'AR pronta ✓' : 'Questo browser/dispositivo non supporta l\'AR WebXR. Installa “Google Play Services per AR” dal Play Store e usa Chrome.';
  }
  st.className = 'status ' + (ok ? 'ok' : 'bad');
  btn.disabled = !ok;
  btn.onclick = start;
  if (ok) import('three').catch(() => {}); // precarica three.js
}

async function start() {
  const overlay = $('#arOverlay');
  overlay.hidden = false;
  let session;
  try {
    session = await navigator.xr.requestSession('immersive-ar', {
      requiredFeatures: ['hit-test'], optionalFeatures: ['dom-overlay'], domOverlay: { root: overlay },
    });
  } catch (e) { overlay.hidden = true; toast('Impossibile avviare l\'AR: ' + e.message, 4000); return; }

  let THREE;
  try { THREE = await import('three'); }
  catch { session.end(); toast('Serve internet al primo avvio dell\'AR (scarico three.js)'); return; }

  const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
  renderer.setPixelRatio(devicePixelRatio); renderer.setSize(innerWidth, innerHeight);
  renderer.domElement.className = 'xrcanvas';
  document.body.appendChild(renderer.domElement);
  renderer.xr.enabled = true;
  renderer.xr.setReferenceSpaceType('local');
  await renderer.xr.setSession(session);

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(70, innerWidth / innerHeight, 0.01, 30);
  const reticle = new THREE.Mesh(new THREE.RingGeometry(0.012, 0.016, 40).rotateX(-Math.PI / 2),
    new THREE.MeshBasicMaterial({ color: 0xffffff }));
  const rdot = new THREE.Mesh(new THREE.CircleGeometry(0.002, 16).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: 0x22d3ee }));
  reticle.add(rdot);
  reticle.matrixAutoUpdate = false; reticle.visible = false; scene.add(reticle);

  const ptGeo = new THREE.SphereGeometry(0.004, 16, 12);
  const ptMat = new THREE.MeshBasicMaterial({ color: 0x22d3ee });
  const lineMat = new THREE.LineBasicMaterial({ color: 0x22d3ee });
  const liveGeo = new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(), new THREE.Vector3()]);
  const live = new THREE.Line(liveGeo, new THREE.LineDashedMaterial({ color: 0xffffff, dashSize: 0.01, gapSize: 0.006 }));
  live.visible = false; scene.add(live);

  function sprite(text) {
    const c = document.createElement('canvas'); c.width = 320; c.height = 96;
    const g = c.getContext('2d');
    g.fillStyle = 'rgba(10,12,16,.85)'; g.beginPath(); g.roundRect(0, 0, 320, 96, 30); g.fill();
    g.fillStyle = '#fff'; g.font = 'bold 50px system-ui,sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle';
    g.fillText(text, 160, 50);
    const tex = new THREE.CanvasTexture(c); tex.colorSpace = THREE.SRGBColorSpace;
    const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, depthTest: false }));
    s.scale.set(0.07, 0.021, 1); s.renderOrder = 10;
    return s;
  }

  let last = null, chain = false;
  const stack = [], results = [];

  function addPoint() {
    if (!reticle.visible) { toast('Inquadra una superficie finché compare il mirino'); return; }
    const p = new THREE.Vector3().setFromMatrixPosition(reticle.matrix);
    const mesh = new THREE.Mesh(ptGeo, ptMat); mesh.position.copy(p); scene.add(mesh);
    const entry = { objs: [mesh], prevLast: last, result: null };
    if (last) {
      const len = last.distanceTo(p) * 1000;
      const line = new THREE.Line(new THREE.BufferGeometry().setFromPoints([last, p]), lineMat);
      const lab = sprite(fmt(len)); lab.position.copy(last).add(p).multiplyScalar(0.5); lab.position.y += 0.02;
      scene.add(line, lab); entry.objs.push(line, lab);
      entry.result = { nome: `AR ${saved.length + results.length + 1}`, mm: +len.toFixed(1) };
      results.push(entry.result);
      last = chain ? p : null;
      navigator.vibrate?.(30);
    } else last = p;
    stack.push(entry);
  }
  function undo() {
    const e = stack.pop(); if (!e) return;
    e.objs.forEach(o => scene.remove(o));
    if (e.result) results.splice(results.indexOf(e.result), 1);
    last = e.prevLast;
  }

  const bar = overlay.querySelector('.arbar');
  const block = e => e.preventDefault();
  bar.addEventListener('beforexrselect', block);
  $('#arAdd').onclick = addPoint;
  $('#arUndo').onclick = undo;
  $('#arChain').onclick = () => { chain = !chain; $('#arChain').textContent = 'Catena: ' + (chain ? 'sì' : 'no'); };
  $('#arExit').onclick = () => session.end();
  session.addEventListener('select', addPoint);

  const viewer = await session.requestReferenceSpace('viewer');
  const hitSource = await session.requestHitTestSource({ space: viewer });
  const liveEl = $('#arLive');
  const cur = new THREE.Vector3();

  renderer.setAnimationLoop((t, frame) => {
    if (!frame) return;
    const hits = frame.getHitTestResults(hitSource);
    if (hits.length) {
      const pose = hits[0].getPose(renderer.xr.getReferenceSpace());
      reticle.visible = !!pose;
      if (pose) reticle.matrix.fromArray(pose.transform.matrix);
    } else reticle.visible = false;
    if (reticle.visible) {
      cur.setFromMatrixPosition(reticle.matrix);
      if (last) {
        liveGeo.setFromPoints([last, cur]); live.computeLineDistances(); live.visible = true;
        liveEl.textContent = fmt(last.distanceTo(cur) * 1000);
      } else { live.visible = false; liveEl.textContent = results.length ? `Ultima: ${fmt(results.at(-1).mm)}` : 'Tocca per il 1° punto'; }
    } else { live.visible = false; liveEl.textContent = 'Cerca una superficie…'; }
    renderer.render(scene, camera);
  });

  session.addEventListener('end', () => {
    renderer.setAnimationLoop(null);
    hitSource.cancel?.();
    bar.removeEventListener('beforexrselect', block);
    renderer.dispose(); renderer.domElement.remove();
    overlay.hidden = true;
    if (results.length) { saved.push(...results); persist(); renderSaved(); toast(`${results.length} misure salvate`); }
  });
}
