import { initializeApp } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-app.js";
import {
  getAuth,
  setPersistence,
  browserLocalPersistence,
  browserSessionPersistence,
  signInWithEmailAndPassword,
  signOut,
  onAuthStateChanged
} from "https://www.gstatic.com/firebasejs/10.12.2/firebase-auth.js";
import {
  getFirestore,
  collection,
  doc,
  getDoc,
  getDocs,
  addDoc,
  serverTimestamp
} from "https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js";

const firebaseConfig = {
  apiKey: "AIzaSyCq9ZiemTK1Xfw8VK14Rompuf2iCu_bJcg",
  authDomain: "gmc-flash-briefing.firebaseapp.com",
  projectId: "gmc-flash-briefing",
  storageBucket: "gmc-flash-briefing.firebasestorage.app",
  messagingSenderId: "978730957450",
  appId: "1:978730957450:web:7f9a909a0f324a2e848b73",
  measurementId: "G-MJM4D7C5XN"
};

const GATE1_USER = "gatehouse";
const GATE1_INTERNAL_EMAIL = "gatehouse@reschio.internal";
const REVEAL_SECONDS = 20;

const app = initializeApp(firebaseConfig);
const authIndex = getAuth(app);
await setPersistence(authIndex, browserLocalPersistence);
const dbIndex = getFirestore(app);

const appCodes = initializeApp(firebaseConfig, "codesGate");
const authCodes = getAuth(appCodes);
await setPersistence(authCodes, browserSessionPersistence);
const dbCodes = getFirestore(appCodes);

let indexItems = [];
let activeCategory = "TUTTI";
let selectedItem = null;
let revealTimer = null;

const $ = (id) => document.getElementById(id);

const gate1View = $("gate1View");
const searchView = $("searchView");
const detailView = $("detailView");
const gate2Modal = $("gate2Modal");
const headerControls = $("headerControls");
const roleBadge = $("roleBadge");
const searchInput = $("searchInput");
const alarmList = $("alarmList");
const listStatus = $("listStatus");
const filterChips = Array.from(document.querySelectorAll("#filterChips .chip"));

function escapeHtml(s = "") {
  return String(s).replace(/[&<>"']/g, (c) => (
    { "&": "\u0026amp;", "<": "\u0026lt;", ">": "\u0026gt;", '"': "\u0026quot;", "'": "\u0026#39;" }[c]
  ));
}

function showView(view) {
  gate1View.classList.add("hidden");
  searchView.classList.add("hidden");
  detailView.classList.add("hidden");
  view.classList.remove("hidden");
}

function hideCodes() {
  if (revealTimer) {
    clearInterval(revealTimer);
    revealTimer = null;
  }
  $("valDisarm").textContent = "••••••";
  $("valArm").textContent = "••••••";
  $("watermark").classList.add("hidden");
  $("watermark").textContent = "";
  $("countdownWrap").classList.add("hidden");
  $("countdownBar").style.width = "100%";
  $("revealStatus").classList.add("hidden");
  $("revealBtn").disabled = false;
  $("revealBtn").textContent = "MOSTRA CODICE (20s)";
}

function renderList() {
  alarmList.innerHTML = "";
  if (!indexItems.length) {
    listStatus.textContent = "Nessuna struttura presente nell'indice.";
    return;
  }
  const q = searchInput.value.trim().toLowerCase();
  const filtered = indexItems.filter((item) => {
    const catOk = activeCategory === "TUTTI" || (item.categoria || "").toUpperCase() === activeCategory;
    const textOk = !q || (item.nome || "").toLowerCase().includes(q) || (item.id || "").toLowerCase().includes(q);
    return catOk && textOk;
  });

  if (!filtered.length) {
    listStatus.textContent = "Nessun risultato trovato.";
    return;
  }
  listStatus.textContent = "";

  filtered.forEach((item) => {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "match-item";
    btn.innerHTML = `
      <div>
        <div class="match-name">${escapeHtml(item.nome || item.id)}</div>
        <div class="match-cat">${escapeHtml(item.categoria || "—")}</div>
      </div>
      <span class="sub">Apri →</span>
    `;
    btn.addEventListener("click", () => openDetail(item));
    alarmList.appendChild(btn);
  });
}

function openDetail(item) {
  selectedItem = item;
  hideCodes();
  $("detailName").textContent = item.nome || item.id;
  $("detailCat").textContent = item.categoria || "—";
  $("valKeypad").textContent = item.tastiera || "—";
  $("valGH").textContent = item.gestione_gh || "—";
  $("valNotes").textContent = item.note || "—";
  $("detailError").textContent = "";
  showView(detailView);
}

function openGate2Modal() {
  $("gate2Error").textContent = "";
  $("gate2Modal").classList.remove("hidden");
  $("gate2Email").focus();
}

function closeGate2Modal() {
  $("gate2Modal").classList.add("hidden");
  $("gate2Password").value = "";
}

async function fetchAndRevealCode(user, role, cognome) {
  $("revealBtn").disabled = true;
  $("revealBtn").textContent = "CARICAMENTO...";
  $("detailError").textContent = "";

  try {
    await addDoc(collection(dbCodes, "reschio_alarm_logs"), {
      uid: user.uid,
      email: user.email,
      operatore_cognome: cognome,
      struttura_id: selectedItem.id,
      azione: "VIEW",
      timestamp: serverTimestamp()
    });

    const snap = await getDoc(doc(dbCodes, "reschio_alarms", selectedItem.id));
    if (!snap.exists()) throw new Error("Documento codici non trovato.");
    const data = snap.data();

    $("valDisarm").textContent = data.disattivazione || "—";
    $("valArm").textContent = data.attivazione || "—";

    const now = new Date().toLocaleString("it-IT");
    $("watermark").textContent = `${cognome}\n${user.email}\n${now}`;
    $("watermark").classList.remove("hidden");
    $("revealStatus").classList.remove("hidden");
    $("countdownWrap").classList.remove("hidden");

    let left = REVEAL_SECONDS;
    $("revealBtn").textContent = `NASCOSTO TRA ${left}s`;
    $("countdownBar").style.width = "100%";

    revealTimer = setInterval(() => {
      left -= 1;
      $("countdownBar").style.width = `${Math.max(0, (left / REVEAL_SECONDS) * 100)}%`;
      if (left <= 0) {
        hideCodes();
      } else {
        $("revealBtn").textContent = `NASCOSTO TRA ${left}s`;
      }
    }, 1000);
  } catch (err) {
    $("detailError").textContent = "Errore autorizzazione o rete: " + err.message;
    hideCodes();
  }
}

$("gate1Form").addEventListener("submit", async (e) => {
  e.preventDefault();
  $("gate1Error").textContent = "";
  const u = $("gate1User").value.trim().toLowerCase();
  const p = $("gate1Password").value;
  if (u !== GATE1_USER) {
    $("gate1Error").textContent = "Nome utente non valido.";
    return;
  }
  $("gate1Btn").disabled = true;
  try {
    await signInWithEmailAndPassword(authIndex, GATE1_INTERNAL_EMAIL, p);
  } catch {
    $("gate1Error").textContent = "Credenziali 1° Cancello non valide.";
  } finally {
    $("gate1Btn").disabled = false;
  }
});

$("gate2Form").addEventListener("submit", async (e) => {
  e.preventDefault();
  $("gate2Error").textContent = "";
  $("gate2Submit").disabled = true;

  try {
    const email = $("gate2Email").value.trim();
    const pass = $("gate2Password").value;
    const rawSurname = $("gate2Surname").value.trim().toUpperCase().replace(/\s+/g, " ");

    const cred = await signInWithEmailAndPassword(authCodes, email, pass);
    const user = cred.user;
    const profileSnap = await getDoc(doc(dbCodes, "reschio_users", user.uid));
    if (!profileSnap.exists() || profileSnap.data().attivo !== true) {
      await signOut(authCodes);
      throw new Error("Account non autorizzato per i codici.");
    }

    const role = profileSnap.data().ruolo || "gatehouse";
    if (role !== "supervisor" && rawSurname.length < 2) {
      await signOut(authCodes);
      throw new Error("Inserisci almeno 2 caratteri nel cognome operatore.");
    }

    const cognome = role === "supervisor" ? (rawSurname || "SUPERVISORE") : rawSurname;
    closeGate2Modal();
    await fetchAndRevealCode(user, role, cognome);
  } catch (err) {
    $("gate2Error").textContent = err.message || "Credenziali 2° Cancello non valide.";
  } finally {
    $("gate2Submit").disabled = false;
  }
});

$("gate2Close").addEventListener("click", closeGate2Modal);
$("revealBtn").addEventListener("click", openGate2Modal);

$("backBtn").addEventListener("click", () => {
  hideCodes();
  selectedItem = null;
  showView(searchView);
});

$("logoutBtn").addEventListener("click", async () => {
  hideCodes();
  await signOut(authCodes).catch(() => {});
  await signOut(authIndex).catch(() => {});
});

searchInput.addEventListener("input", renderList);

filterChips.forEach((chip) => {
  chip.addEventListener("click", () => {
    filterChips.forEach((c) => c.classList.remove("active"));
    chip.classList.add("active");
    activeCategory = chip.dataset.cat;
    renderList();
  });
});

onAuthStateChanged(authIndex, async (user) => {
  if (!user) {
    indexItems = [];
    headerControls.classList.add("hidden");
    hideCodes();
    showView(gate1View);
    return;
  }

  try {
    const idxSnap = await getDocs(collection(dbIndex, "reschio_alarms_index"));
    indexItems = idxSnap.docs
      .map((d) => ({ id: d.id, ...d.data() }))
      .sort((a, b) => (a.nome || a.id).localeCompare(b.nome || b.id, "it"));

    roleBadge.textContent = "GATEHOUSE";
    headerControls.classList.remove("hidden");
    renderList();
    showView(searchView);
  } catch (err) {
    $("gate1Error").textContent = "Errore caricamento schede: " + err.message;
    await signOut(authIndex);
  }
});
