import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';

// ─────────────────────────────────────────────
// 1. ESCENA, CÁMARA, RENDERER
// ─────────────────────────────────────────────
const scene = new THREE.Scene();
scene.background = new THREE.Color(0xd9a37a);
scene.fog = new THREE.Fog(0xd9a37a, 25, 90);

const camera = new THREE.PerspectiveCamera(60, window.innerWidth / window.innerHeight, 0.1, 200);
camera.position.set(0, 3.2, 7);

const renderer = new THREE.WebGLRenderer({ antialias: true });
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.setPixelRatio(window.devicePixelRatio);
renderer.shadowMap.enabled = true;
document.body.appendChild(renderer.domElement);

// OrbitControls: arrastrar con el ratón = girar alrededor del objetivo, rueda = zoom
const controls = new OrbitControls(camera, renderer.domElement);
controls.enableDamping = true;            // movimiento con inercia suave
controls.enablePan = false;               // el objetivo siempre es el rover
controls.minDistance = 2;
controls.maxDistance = 30;
controls.maxPolarAngle = Math.PI / 2 - 0.05; // no permite pasar por debajo del suelo
controls.target.set(0, 0.9, 0);
controls.update();

// ─────────────────────────────────────────────
// 2. LUCES
// ─────────────────────────────────────────────
scene.add(new THREE.AmbientLight(0xffb38a, 0.6));

const sun = new THREE.DirectionalLight(0xffd2a8, 2.2);
sun.castShadow = true;
sun.shadow.camera.left = -15;
sun.shadow.camera.right = 15;
sun.shadow.camera.top = 15;
sun.shadow.camera.bottom = -15;
scene.add(sun);
scene.add(sun.target); // el sol apunta a su "target"; lo moveremos con el rover

// ─────────────────────────────────────────────
// 3. SUELO Y ROCAS
// ─────────────────────────────────────────────
// ── TEXTURAS ──────────────────────────────────────────────────────────────
// Una textura es una imagen que se "pega" sobre una superficie a través de un material (propiedad map).
// Los archivos están en la carpeta texturas/ del proyecto.
THREE.Cache.enabled = true;               // si pedimos la misma imagen varias veces, solo se descarga una
const cargador = new THREE.TextureLoader();
const anisotropia = renderer.capabilities.getMaxAnisotropy(); // mejora la nitidez de las texturas vistas de lado

function cargarTextura(archivo, { repetirX = 1, repetirY = 1, color = true } = {}) {
  const tex = cargador.load('texturas/' + archivo);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;   // permite repetir la imagen en vez de estirarla
  tex.repeat.set(repetirX, repetirY);             // cuántas veces se repite en cada eje
  tex.anisotropy = anisotropia;
  if (color) tex.colorSpace = THREE.SRGBColorSpace; // las imágenes de color van en sRGB
  return tex;
}

const texMarte = cargarTextura('suelo_marte.jpg', { repetirX: 40, repetirY: 40 }); // textura 1: suelo
const floor = new THREE.Mesh(
  new THREE.PlaneGeometry(200, 200),
  new THREE.MeshStandardMaterial({ map: texMarte, bumpMap: texMarte, bumpScale: 2, roughness: 1 })
);
floor.rotation.x = -Math.PI / 2;
floor.receiveShadow = true;
scene.add(floor);

const matRoca = new THREE.MeshStandardMaterial({ color: 0x6b3a26, roughness: 1, flatShading: true });
const matRocaPequena = new THREE.MeshStandardMaterial({ color: 0x9c5b3b, roughness: 1, flatShading: true }); // más claras = agarrables

const rocas = []; // todas las rocas, para poder buscar cuál está al alcance de la pinza

function crearRoca(s, x, z) {
  const roca = new THREE.Mesh(new THREE.DodecahedronGeometry(s), s <= 0.25 ? matRocaPequena : matRoca);
  roca.position.set(x, s * 0.6, z);
  roca.rotation.set(Math.random() * 3, Math.random() * 3, Math.random() * 3);
  roca.castShadow = roca.receiveShadow = true;
  roca.userData = { radio: s, agarrable: s <= 0.25, cayendo: false, vy: 0 };
  scene.add(roca);
  rocas.push(roca);
}

// Rocas grandes y medianas repartidas por el terreno
for (let i = 0; i < 80; i++) {
  const x = (Math.random() - 0.5) * 120;
  const z = (Math.random() - 0.5) * 120;
  if (Math.hypot(x, z) < 6) continue; // dejar libre la zona de salida
  crearRoca(0.2 + Math.random() * 0.7, x, z);
}

// Tres rocas de muestra justo delante del rover, al alcance del brazo
crearRoca(0.15, 0.6, -2.65);
crearRoca(0.18, 1.2, -2.3);
crearRoca(0.14, -0.1, -2.3);

// Más rocas pequeñas alrededor, para practicar
for (let i = 0; i < 30; i++) {
  const ang = Math.random() * Math.PI * 2;
  const dist = 4 + Math.random() * 12;
  crearRoca(0.1 + Math.random() * 0.12, Math.cos(ang) * dist, Math.sin(ang) * dist);
}

// ─────────────────────────────────────────────
// 4. EL ROVER PERSEVERANCE (1 unidad = 1 metro, a escala real)
//    Datos NASA: ~3 m de largo, 2,7 m de ancho, 2,2 m de alto,
//    6 ruedas de 52,5 cm de diámetro, brazo robótico delante, mástil con cámaras,
//    y antena parabólica de alta ganancia.
//    Las proporciones del cuerpo son aproximadas (la NASA da las medidas totales).
//    Frente del rover = -Z local.
// ─────────────────────────────────────────────
const RADIO_RUEDA = 0.2625;
const ANCHO_RUEDA = 0.4;
const SEPARACION_RUEDAS = 1.15;             // centro del rover → centro de cada rueda
const POSICIONES_Z = [-1.1, 0.25, 1.15];    // delante, medio (algo retrasada), detrás
const ALTO_CUERPO_Y = 0.95;                 // altura del centro del cuerpo

const rover = new THREE.Group();

// Materiales
const matCuerpo = new THREE.MeshStandardMaterial({ color: 0xe6e6e6, metalness: 0.3, roughness: 0.6 });
const matCubierta = new THREE.MeshStandardMaterial({ color: 0xc9c9c9, metalness: 0.4, roughness: 0.5 });

// Textura 2: aluminio cepillado en todas las piezas metálicas (suspensión, radios, garras, dedos…).
// Mismo material en muchas piezas = la textura se carga y se envía a la GPU una sola vez.
const matMetal = new THREE.MeshStandardMaterial({
  map: cargarTextura('aluminio_cepillado.jpg'), color: 0xffffff, metalness: 0.5, roughness: 0.45,
});

// Textura 3: chapa con remaches para el cuerpo y la cubierta.
// BoxGeometry tiene 6 caras y su orden de materiales es [+x, -x, +y, -y, +z, -z].
// Cada cara usa 0..1 de la imagen sin importar su tamaño, así que damos a cada cara un "repeat" distinto
// para que los paneles salgan cuadrados (el cuerpo mide 2,3 × 0,65 × 1,7 m).
function materialChapa(repetirX, repetirY) {
  const tex = cargarTextura('chapa_metal.jpg', { repetirX, repetirY });
  return new THREE.MeshStandardMaterial({ map: tex, bumpMap: tex, bumpScale: 1.5, metalness: 0.3, roughness: 0.6 });
}
const chapaLateral = materialChapa(4, 1);    // caras ±x (2,3 × 0,65)
const chapaFrontal = materialChapa(3, 1);    // caras ±z (1,7 × 0,65)
const chapaSuperior = materialChapa(3, 4);   // cara +y  (1,7 × 2,3)
const materialesCuerpo = [chapaLateral, chapaLateral, chapaSuperior, matCuerpo, chapaFrontal, chapaFrontal];
// Textura 4: panel solar. La cubierta mide 1,8 × 2,4 m y la imagen representa un módulo de 0,9 × 0,8 m,
// así que la repetimos 2 veces en X y 3 en Z: toda la parte superior del rover queda cubierta de módulos,
// y el marco de aluminio dibujado en la imagen forma las juntas entre ellos.
const matPanelSolar = new THREE.MeshStandardMaterial({
  map: cargarTextura('panel_solar.jpg', { repetirX: 2, repetirY: 3 }),
  metalness: 0.6, roughness: 0.25,   // algo brillante, como un cristal
});
// Cara superior (+y, índice 2) = panel solar; los cantos de la placa usan el color liso.
const materialesCubierta = [matCubierta, matCubierta, matPanelSolar, matCubierta, matCubierta, matCubierta];

// Textura 5: banda de rodadura con chevrones en la llanta.
// En un cilindro la U de la imagen recorre la circunferencia y la V recorre el ancho.
const matRueda = new THREE.MeshStandardMaterial({
  map: cargarTextura('rueda_banda.jpg', { repetirX: 8, repetirY: 1 }),
  metalness: 0.5, roughness: 0.5, side: THREE.DoubleSide,
});

const matOscuro = new THREE.MeshStandardMaterial({ color: 0x1a1a1a, metalness: 0.5, roughness: 0.5 });

// ── Cuerpo (la "warm electronics box") y cubierta superior (Rover Equipment Deck)
const cuerpo = new THREE.Mesh(new THREE.BoxGeometry(1.7, 0.65, 2.3), materialesCuerpo);
cuerpo.position.y = ALTO_CUERPO_Y;
rover.add(cuerpo);

const cubierta = new THREE.Mesh(new THREE.BoxGeometry(1.8, 0.05, 2.4), materialesCubierta);
cubierta.position.y = ALTO_CUERPO_Y + 0.325 + 0.025;
rover.add(cubierta);
const Y_CUBIERTA = ALTO_CUERPO_Y + 0.35;  // altura del centro de la placa de la cubierta

// ── Suspensión rocker-bogie (simplificada): barra lateral + patas a cada rueda
for (const lado of [-1, 1]) {
  const barra = new THREE.Mesh(new THREE.BoxGeometry(0.07, 0.07, 2.5), matMetal);
  barra.position.set(lado * 0.93, 0.62, 0.05);
  rover.add(barra);

  const union = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.08, 0.2), matMetal);
  union.position.set(lado * 0.89, 0.66, 0);
  rover.add(union);

  for (const z of POSICIONES_Z) {
    const pata = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.38, 0.06), matMetal);
    pata.position.set(lado * 0.95, 0.44, z);
    rover.add(pata);
  }
}

// ── Ruedas: llanta de aluminio hueca + radios + garras (cleats) en el borde
const ruedas = [];

function crearRueda() {
  const rueda = new THREE.Group(); // gira sobre su eje X

  // Llanta: cilindro hueco (sin tapas). Rotamos la geometría para que el eje sea X.
  const geo = new THREE.CylinderGeometry(RADIO_RUEDA, RADIO_RUEDA, ANCHO_RUEDA, 32, 1, true);
  geo.rotateZ(Math.PI / 2);
  rueda.add(new THREE.Mesh(geo, matRueda));

  // Buje central
  const buje = new THREE.CylinderGeometry(0.05, 0.05, ANCHO_RUEDA * 0.8, 12);
  buje.rotateZ(Math.PI / 2);
  rueda.add(new THREE.Mesh(buje, matOscuro));

  // 6 radios
  for (let k = 0; k < 6; k++) {
    const pivote = new THREE.Group();
    pivote.rotation.x = (k / 6) * Math.PI * 2;
    const radio = new THREE.Mesh(new THREE.BoxGeometry(0.03, RADIO_RUEDA * 0.95, 0.03), matMetal);
    radio.position.y = RADIO_RUEDA * 0.5;
    pivote.add(radio);
    rueda.add(pivote);
  }

  // 24 garras repartidas por el borde (dan agarre y dejan ver el giro)
  const N = 24;
  for (let k = 0; k < N; k++) {
    const ang = (k / N) * Math.PI * 2;
    const garra = new THREE.Mesh(new THREE.BoxGeometry(ANCHO_RUEDA * 0.95, 0.025, 0.035), matMetal);
    garra.position.set(0, RADIO_RUEDA * Math.cos(ang), RADIO_RUEDA * Math.sin(ang));
    garra.rotation.x = ang;
    rueda.add(garra);
  }
  return rueda;
}

for (const lado of [-1, 1]) {
  for (const z of POSICIONES_Z) {
    const rueda = crearRueda();
    rueda.position.set(lado * SEPARACION_RUEDAS, RADIO_RUEDA, z);
    rover.add(rueda);
    ruedas.push({ obj: rueda, lado });
  }
}

// ── Mástil con cabeza de cámaras (delante a la izquierda de la cubierta)
const mastilGrupo = new THREE.Group();
mastilGrupo.position.set(-0.45, 0, -0.75);

const mastil = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.035, 0.7, 12), matMetal);
mastil.position.y = Y_CUBIERTA + 0.35;
mastilGrupo.add(mastil);

const cabeza = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.2, 0.2), matCuerpo);
cabeza.position.y = 2.08;
mastilGrupo.add(cabeza);

// Lente grande de SuperCam (centro de la cabeza)
const lenteGeo = new THREE.CylinderGeometry(0.055, 0.055, 0.05, 20);
lenteGeo.rotateX(Math.PI / 2);
const lenteSuper = new THREE.Mesh(lenteGeo, matOscuro);
lenteSuper.position.set(0, 2.08, -0.11);
mastilGrupo.add(lenteSuper);

// Dos Mastcam-Z debajo de la cabeza + dos cámaras de navegación a los lados
for (const lado of [-1, 1]) {
  const mastcam = new THREE.Mesh(new THREE.BoxGeometry(0.13, 0.1, 0.12), matCuerpo);
  mastcam.position.set(lado * 0.11, 1.93, -0.03);
  mastilGrupo.add(mastcam);

  const lenteMc = new THREE.Mesh(lenteGeo.clone().scale(0.5, 1, 0.5), matOscuro);
  lenteMc.position.set(lado * 0.11, 1.93, -0.095);
  mastilGrupo.add(lenteMc);

  const nav = new THREE.Mesh(new THREE.BoxGeometry(0.07, 0.07, 0.08), matOscuro);
  nav.position.set(lado * 0.3, 2.08, 0);
  mastilGrupo.add(nav);
}
rover.add(mastilGrupo);

// ── Antena parabólica de alta ganancia (zona media-trasera, lado izquierdo de la cubierta)
//    Poste → articulación (eje horizontal) → plato cóncavo + bocina en el foco, sujeta por 3 puntales.
const matAntena = new THREE.MeshStandardMaterial({
  color: 0xf2f2f2, metalness: 0.4, roughness: 0.4, side: THREE.DoubleSide, // el plato se ve por dentro y por fuera
});

// Un puntal es un cilindro fino que une dos puntos a y b (se coloca en el punto medio y se orienta hacia b)
function puntal(a, b, radio, material) {
  const dir = new THREE.Vector3().subVectors(b, a);
  const m = new THREE.Mesh(new THREE.CylinderGeometry(radio, radio, dir.length(), 6), material);
  m.position.copy(a).addScaledVector(dir, 0.5);
  m.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir.normalize()); // gira el eje Y del cilindro hacia dir
  return m;
}

const antenaBase = new THREE.Group();
antenaBase.position.set(-0.55, Y_CUBIERTA + 0.025, 0.45); // sobre la superficie de la cubierta
rover.add(antenaBase);

const poste = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.045, 0.3, 12), matMetal);
poste.position.y = 0.15;
antenaBase.add(poste);

// Articulación: un cilindro horizontal en lo alto del poste, sobre el que se inclina el plato
const ejeAntenaGeo = new THREE.CylinderGeometry(0.025, 0.025, 0.16, 10);
ejeAntenaGeo.rotateZ(Math.PI / 2);
const ejeAntena = new THREE.Mesh(ejeAntenaGeo, matOscuro);
ejeAntena.position.y = 0.3;
antenaBase.add(ejeAntena);

// Plato: casquete de esfera. Con thetaStart = π - θ cogemos el casquete de abajo, cuya cara cóncava mira hacia +Y.
const RADIO_PLATO = 0.25;
const THETA = 0.8;
const R_ESFERA = RADIO_PLATO / Math.sin(THETA);
const FONDO_PLATO = R_ESFERA * (1 - Math.cos(THETA));
const platoGeo = new THREE.SphereGeometry(R_ESFERA, 32, 8, 0, Math.PI * 2, Math.PI - THETA, THETA);
platoGeo.translate(0, R_ESFERA, 0); // el centro del plato queda en el origen del grupo

const antena = new THREE.Group();     // grupo que se inclina sobre la articulación
antena.position.y = 0.3;
antena.rotation.x = 0.9;              // el plato mira hacia arriba y hacia atrás
antenaBase.add(antena);

antena.add(new THREE.Mesh(platoGeo, matAntena));

// Bocina (alimentador) en el foco y tres puntales desde el borde del plato
const FOCO_Y = 0.17;
const bocina = new THREE.Mesh(new THREE.CylinderGeometry(0.028, 0.012, 0.07, 12), matOscuro);
bocina.position.y = FOCO_Y + 0.02;
antena.add(bocina);
for (const ang of [Math.PI / 2, Math.PI / 2 + (Math.PI * 2) / 3, Math.PI / 2 + (Math.PI * 4) / 3]) {
  const borde = new THREE.Vector3(Math.cos(ang) * RADIO_PLATO, FONDO_PLATO, Math.sin(ang) * RADIO_PLATO);
  antena.add(puntal(borde, new THREE.Vector3(0, FOCO_Y, 0), 0.007, matMetal));
}

// ── Brazo robótico articulado con pinza
//    Cadena de articulaciones (cada una es un Group dentro del anterior):
//    base (gira en Y) → hombro (gira en X) → codo (gira en X) → muñeca → dedos
//    Si giras el hombro, se mueve TODO lo que cuelga de él: ese es el truco de los grupos anidados.
const L1 = 0.9;   // longitud del brazo superior
const L2 = 0.8;   // longitud del antebrazo

const brazoBase = new THREE.Group();
brazoBase.position.set(0.6, 0.9, -1.15);
rover.add(brazoBase);

brazoBase.add(new THREE.Mesh(new THREE.CylinderGeometry(0.13, 0.15, 0.26, 16), matMetal)); // pedestal

const ejeGeo = new THREE.CylinderGeometry(0.085, 0.085, 0.2, 14);
ejeGeo.rotateZ(Math.PI / 2); // eje horizontal (X): las articulaciones giran sobre él

const hombro = new THREE.Group();
brazoBase.add(hombro);
hombro.add(new THREE.Mesh(ejeGeo, matOscuro));
const brazoSup = new THREE.Mesh(new THREE.BoxGeometry(0.09, 0.09, L1), matCuerpo);
brazoSup.position.z = -L1 / 2;
hombro.add(brazoSup);

const codo = new THREE.Group();
codo.position.z = -L1;
hombro.add(codo);
codo.add(new THREE.Mesh(ejeGeo, matOscuro));
const antebrazo = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.08, L2), matCuerpo);
antebrazo.position.z = -L2 / 2;
codo.add(antebrazo);

const muneca = new THREE.Group();
muneca.position.z = -L2;
codo.add(muneca);

// Pinza: una palma y dos dedos, cada dedo con su propio pivote para poder abrirse
const PIVOTE_X = 0.07;      // separación del pivote de cada dedo al centro
const LARGO_DEDO = 0.4;
const GROSOR_DEDO = 0.04;
const Z_DEDOS = 0.08;       // dónde empiezan los dedos (justo donde acaba la palma)
const Z_AGARRE = 0.25;      // a qué distancia del pivote queda el centro de lo que se agarra
const ANG_MIN = -0.2;       // dedos cerrados (ligeramente cruzados)
const ANG_MAX = 0.9;        // dedos totalmente abiertos

const palma = new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.1, Z_DEDOS), matOscuro);
palma.position.z = -Z_DEDOS / 2;
muneca.add(palma);

const dedos = [];
for (const lado of [-1, 1]) {
  const pivote = new THREE.Group();
  pivote.position.set(lado * PIVOTE_X, 0, -Z_DEDOS);
  const dedo = new THREE.Mesh(new THREE.BoxGeometry(GROSOR_DEDO, 0.06, LARGO_DEDO), matMetal);
  dedo.position.z = -LARGO_DEDO / 2;
  pivote.add(dedo);
  muneca.add(pivote);
  dedos.push({ pivote, lado });
}

// Dos "puntos de referencia" invisibles: el centro de agarre y la punta de los dedos
const puntoAgarre = new THREE.Object3D();
puntoAgarre.position.z = -(Z_DEDOS + Z_AGARRE);
muneca.add(puntoAgarre);
const puntaPinza = new THREE.Object3D();
puntaPinza.position.z = -(Z_DEDOS + LARGO_DEDO);
muneca.add(puntaPinza);

// Estado del brazo (ángulos en radianes) y pose inicial plegada
const brazoEstado = { yaw: 0, pitch: 0.6, codo: -1.8, agarre: 1, roca: null }; // agarre: 0 cerrada … 1 abierta
const ANG_MUNECA = -1.2; // la pinza siempre apunta ~69° hacia abajo, se compensa automáticamente

function aplicarPoseBrazo() {
  const e = brazoEstado;
  brazoBase.rotation.y = e.yaw;
  hombro.rotation.x = e.pitch;
  codo.rotation.x = e.codo;
  muneca.rotation.x = ANG_MUNECA - (e.pitch + e.codo);
  const ang = ANG_MIN + e.agarre * (ANG_MAX - ANG_MIN);
  for (const { pivote, lado } of dedos) pivote.rotation.y = -lado * ang; // izquierdo +ang, derecho -ang
}
aplicarPoseBrazo();

// ── Faros delanteros: dos lámparas (aspecto) + dos SpotLight (la luz de verdad)
//    Se encienden / apagan con la barra espaciadora.
const matLampara = new THREE.MeshStandardMaterial({
  color: 0xffffee, emissive: 0xffe9a8, emissiveIntensity: 0, // "emissive" = brilla por sí mismo
});
const faroGeo = new THREE.CylinderGeometry(0.08, 0.08, 0.08, 16);
faroGeo.rotateX(Math.PI / 2);
const lenteFaroGeo = new THREE.CylinderGeometry(0.06, 0.06, 0.02, 16);
lenteFaroGeo.rotateX(Math.PI / 2);

const focos = [];
for (const lado of [-1, 1]) {
  const x = lado * 0.25;

  const carcasa = new THREE.Mesh(faroGeo, matOscuro);
  carcasa.position.set(x, 1.1, -1.19);
  rover.add(carcasa);

  const lente = new THREE.Mesh(lenteFaroGeo, matLampara);
  lente.position.set(x, 1.1, -1.24);
  rover.add(lente);

  // SpotLight: cono de luz. (color, intensidad, alcance, ángulo, penumbra, decaimiento)
  const foco = new THREE.SpotLight(0xfff2d6, 0, 45, Math.PI / 6, 0.5, 2);
  foco.position.set(x, 1.1, -1.25);
  const objetivo = new THREE.Object3D();     // hacia dónde apunta el foco
  objetivo.position.set(x, 0.1, -12);        // coordenadas locales: delante y un poco hacia el suelo
  rover.add(objetivo);
  foco.target = objetivo;
  rover.add(foco);
  focos.push(foco);
}

let farosEncendidos = false;
function alternarFaros() {
  farosEncendidos = !farosEncendidos;
  for (const f of focos) f.intensity = farosEncendidos ? 150 : 0;
  matLampara.emissiveIntensity = farosEncendidos ? 3 : 0;
}

// Todas las piezas proyectan sombra
rover.traverse((o) => { if (o.isMesh) o.castShadow = true; });
scene.add(rover);

// ─────────────────────────────────────────────
// 5. TECLADO
// ─────────────────────────────────────────────
const teclas = {};   // por nombre de tecla (flechas)
const cod = {};      // por tecla física: 'KeyW', 'ShiftLeft'… (no cambia con Shift/Mayús)
window.addEventListener('keydown', (e) => {
  teclas[e.key] = true;
  cod[e.code] = true;
  if (e.key.startsWith('Arrow')) e.preventDefault();
  if (e.code === 'KeyC' && !e.repeat) alternarCamara();
  if (e.code === 'Space') {
    e.preventDefault();               // evita que la página haga scroll
    if (!e.repeat) alternarFaros();   // e.repeat: ignora la repetición al mantener pulsada la tecla
  }
});
window.addEventListener('keyup', (e) => { teclas[e.key] = false; cod[e.code] = false; });

// ─────────────────────────────────────────────
// 6. BUCLE DE ANIMACIÓN
// ─────────────────────────────────────────────
const VELOCIDAD = 3;     // metros por segundo (mucho más rápido que el rover real, para poder jugar)
const VEL_GIRO = 1.2;    // radianes por segundo
const clock = new THREE.Clock();
const adelante = new THREE.Vector3();
const objetivoCam = new THREE.Vector3();
const OFFSET_CAM = new THREE.Vector3(0, 3.2, 7); // posición de la cámara respecto al rover

const clamp = THREE.MathUtils.clamp;
const posTmp = new THREE.Vector3();
const posAgarre = new THREE.Vector3();
const origen = new THREE.Vector3();

// Apertura mínima de la pinza para sujetar una roca de radio s (sin aplastarla).
// Sale de la geometría: el borde interior del dedo, a la altura de la roca, debe tocarla.
function gripMinPara(s) {
  const ang = Math.atan(Math.max(0, s + GROSOR_DEDO / 2 - PIVOTE_X) / Z_AGARRE);
  return Math.max(0, (ang - ANG_MIN) / (ANG_MAX - ANG_MIN));
}

function actualizarBrazo(delta) {
  const e = brazoEstado;
  const shift = cod['ShiftLeft'] || cod['ShiftRight'];
  const dx = (cod['KeyA'] ? 1 : 0) - (cod['KeyD'] ? 1 : 0);   // A: izquierda, D: derecha
  const dy = (cod['KeyW'] ? 1 : 0) - (cod['KeyS'] ? 1 : 0);   // W: subir, S: bajar
  const antes = { yaw: e.yaw, pitch: e.pitch, codo: e.codo };

  e.yaw = clamp(e.yaw + dx * 1.2 * delta, -1.3, 1.3);
  if (shift) e.codo = clamp(e.codo + dy * 1.3 * delta, -2.4, 0.2);    // Shift + W/S: codo
  else e.pitch = clamp(e.pitch + dy * 1.0 * delta, -0.7, 1.3);        // W/S: hombro
  aplicarPoseBrazo();

  // La pinza no puede atravesar el suelo: si lo hace, deshacemos el movimiento
  rover.updateMatrixWorld(true);
  puntaPinza.getWorldPosition(posTmp);
  if (posTmp.y < 0.03) {
    Object.assign(e, antes);
    aplicarPoseBrazo();
  }

  // ── Pinza: R abre, E cierra
  const dp = (cod['KeyR'] ? 1 : 0) - (cod['KeyE'] ? 1 : 0);
  const sosteniendo = e.roca;
  const minAgarre = sosteniendo ? gripMinPara(sosteniendo.userData.radio) : 0;
  e.agarre = clamp(e.agarre + dp * 1.5 * delta, minAgarre, 1);

  if (!sosteniendo && dp < 0) {
    // ¿Hay alguna roca pequeña entre los dedos justo cuando la pinza llega a su anchura?
    rover.updateMatrixWorld(true);
    puntoAgarre.getWorldPosition(posAgarre);
    for (const r of rocas) {
      const u = r.userData;
      if (!u.agarrable || r.parent !== scene) continue;
      if (r.position.distanceTo(posAgarre) > 0.25) continue;
      const m = gripMinPara(u.radio);
      if (e.agarre <= m + 0.02 && e.agarre >= m - 0.1) {
        e.roca = r;
        u.cayendo = false;
        puntoAgarre.attach(r);                 // la roca pasa a ser "hija" de la pinza: se mueve con ella
        e.agarre = Math.max(e.agarre, m);
        break;
      }
    }
  } else if (sosteniendo && dp > 0 && e.agarre > minAgarre + 0.05) {
    scene.attach(sosteniendo);                 // vuelve a la escena conservando su posición en el mundo
    sosteniendo.userData.cayendo = true;
    sosteniendo.userData.vy = 0;
    e.roca = null;
  }
  aplicarPoseBrazo();

  // La roca sujeta se centra suavemente entre los dedos
  if (e.roca) e.roca.position.lerp(origen, 1 - Math.exp(-12 * delta));

  // Rocas soltadas: caen por gravedad hasta el suelo
  for (const r of rocas) {
    const u = r.userData;
    if (!u.cayendo) continue;
    u.vy -= 9.8 * delta;
    r.position.y += u.vy * delta;
    const suelo = u.radio * 0.6;
    if (r.position.y <= suelo) { r.position.y = suelo; u.cayendo = false; }
  }
}

let modoSeguir = false;                       // false = cámara libre (ratón), true = persecución automática
const ultimaPos = new THREE.Vector3();        // posición del rover en el frame anterior

function alternarCamara() {
  modoSeguir = !modoSeguir;
  controls.enabled = !modoSeguir;
}

function animate() {
  requestAnimationFrame(animate);
  const delta = Math.min(clock.getDelta(), 0.05); // limitamos por si la pestaña se queda en pausa

  // Entrada: v = avance (+1 adelante, -1 atrás), giro = +1 izquierda, -1 derecha
  const v = (teclas['ArrowUp'] ? 1 : 0) - (teclas['ArrowDown'] ? 1 : 0);
  const giro = (teclas['ArrowLeft'] ? 1 : 0) - (teclas['ArrowRight'] ? 1 : 0);

  // Girar el rover sobre el eje Y
  const omega = giro * VEL_GIRO;
  rover.rotation.y += omega * delta;

  // Avanzar en la dirección en la que mira (su -Z local convertido a coordenadas del mundo)
  const velLineal = v * VELOCIDAD;
  adelante.set(0, 0, -1).applyQuaternion(rover.quaternion);
  rover.position.addScaledVector(adelante, velLineal * delta);

  // Hacer girar las ruedas: al girar, las de un lado van más rápido que las del otro
  for (const { obj, lado } of ruedas) {
    const velRueda = velLineal + omega * lado * SEPARACION_RUEDAS;
    obj.rotation.x -= (velRueda * delta) / RADIO_RUEDA;
  }

  actualizarBrazo(delta);

  // El sol y sus sombras siguen al rover
  sun.position.set(rover.position.x + 5, 10, rover.position.z + 5);
  sun.target.position.copy(rover.position);

  // Cámara
  if (modoSeguir) {
    // Persecución automática: se coloca detrás del rover
    objetivoCam.copy(OFFSET_CAM).applyQuaternion(rover.quaternion).add(rover.position);
    camera.position.lerp(objetivoCam, 1 - Math.exp(-4 * delta));
    camera.lookAt(rover.position.x, 0.9, rover.position.z);
  } else {
    // Cámara libre: movemos la cámara lo mismo que se movió el rover (así no se queda atrás)
    // y OrbitControls sigue girando alrededor del rover
    camera.position.x += rover.position.x - ultimaPos.x;
    camera.position.z += rover.position.z - ultimaPos.z;
    controls.target.set(rover.position.x, 0.9, rover.position.z);
    controls.update();
  }
  ultimaPos.copy(rover.position);

  renderer.render(scene, camera);
}
animate();

window.addEventListener('resize', () => {
  camera.aspect = window.innerWidth / window.innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(window.innerWidth, window.innerHeight);
});
