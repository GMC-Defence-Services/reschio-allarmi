import re
import sys
import unicodedata
from pathlib import Path
import openpyxl
import firebase_admin
from firebase_admin import credentials, firestore

BASE_DIR = Path.home() / "Progetti/reschio-allarmi/input"
KEY_FILE = BASE_DIR / "serviceAccountKey.json"

def slugify(text: str) -> str:
    text = unicodedata.normalize("NFKD", str(text)).encode("ascii", "ignore").decode("ascii")
    text = text.lower().strip()
    text = re.sub(r"[^a-z0-9]+", "-", text)
    return text.strip("-")

def clean(val) -> str:
    if val is None:
        return ""
    s = str(val).strip()
    return "" if s in ("-", "—", "None") else s

def main():
    dry_run = "--commit" not in sys.argv
    xlsx_files = list(BASE_DIR.glob("*.xlsx"))
    if not xlsx_files:
        print("ERRORE: nessun file .xlsx trovato in", BASE_DIR)
        sys.exit(1)

    xlsx_path = xlsx_files[0]
    print(f"FILE: {xlsx_path.name}")
    print(f"MODALITA: {'DRY-RUN (nessuna scrittura)' if dry_run else 'COMMIT REALE SU FIRESTORE'}\n")

    wb = openpyxl.load_workbook(xlsx_path, data_only=True)
    sheet_name = next((s for s in wb.sheetnames if "allarm" in s.lower()), None)
    if not sheet_name:
        print("ERRORE: foglio Codici Allarmi non trovato. Fogli presenti:", wb.sheetnames)
        sys.exit(1)

    ws = wb[sheet_name]
    records = []
    seen_ids = set()

    for r in range(2, ws.max_row + 1):
        cod = clean(ws.cell(r, 1).value)
        nome = clean(ws.cell(r, 2).value)
        if not nome:
            continue

        tipologia = clean(ws.cell(r, 3).value)
        gestione_gh = clean(ws.cell(r, 4).value)
        disattivazione = clean(ws.cell(r, 5).value)
        attivazione = clean(ws.cell(r, 6).value)
        tastiera = clean(ws.cell(r, 7).value)
        antincendio = clean(ws.cell(r, 8).value)
        dettagli_fire = clean(ws.cell(r, 9).value)

        doc_id = slugify(nome)
        if doc_id in seen_ids:
            doc_id = f"{doc_id}-{r}"
        seen_ids.add(doc_id)

        note_parts = []
        if tipologia:
            note_parts.append(f"Tipologia: {tipologia}")
        if antincendio:
            note_parts.append(f"Antincendio: {antincendio}")
        if dettagli_fire:
            note_parts.append(f"Procedura antincendio: {dettagli_fire}")
        note = " | ".join(note_parts)

        categoria = "STRUTTURE" if any(k in nome.lower() for k in ("tabaccaia", "cantina", "scuderia", "bottega", "chiesa", "ufficio", "gate", "hotel")) else "RENTAL"

        records.append({
            "id": doc_id,
            "index": {
                "nome": nome,
                "codice_sito": cod,
                "categoria": categoria,
                "tastiera": tastiera or "—",
                "gestione_gh": gestione_gh or "—",
                "note": note,
            },
            "secret": {
                "disattivazione": disattivazione or "—",
                "attivazione": attivazione or "—",
            }
        })

    print(f"Trovate {len(records)} strutture pronte per l'import:\n")
    for rec in records:
        print(f"  - [{rec['index']['categoria']}] {rec['id']} -> {rec['index']['nome']} (dis: {rec['secret']['disattivazione'][:18]})")

    if dry_run:
        print("\nDRY-RUN completato. Se l'elenco e' corretto, lancia:")
        print("  python3 ~/Progetti/reschio-allarmi/import_alarms.py --commit")
        return

    if not KEY_FILE.exists():
        print(f"\nERRORE: chiave Firebase non trovata in {KEY_FILE}")
        sys.exit(1)

    cred = credentials.Certificate(str(KEY_FILE))
    firebase_admin.initialize_app(cred)
    db = firestore.client()

    batch = db.batch()
    for rec in records:
        ref_idx = db.collection("reschio_alarms_index").document(rec["id"])
        ref_sec = db.collection("reschio_alarms").document(rec["id"])
        batch.set(ref_idx, rec["index"])
        batch.set(ref_sec, rec["secret"])
    batch.commit()

    print(f"\nOK: caricate {len(records)} strutture su reschio_alarms_index e reschio_alarms.")

if __name__ == "__main__":
    main()
