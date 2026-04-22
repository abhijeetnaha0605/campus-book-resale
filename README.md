# 📚 Campus Book Resale System
### SAP CAP P2P Project — Procure-to-Resale (P2R)

> Students act as Vendors. Books are Materials. Condition-based pricing mirrors SAP Info Records. The full P2P cycle — PR → Approve → PO → GR → Invoice — maps directly to SAP MM transactions.

---

## 🧠 SAP Concept Mapping

| Real Life | SAP Concept | T-Code | In This Project |
|-----------|-------------|--------|----------------|
| Student selling book | Vendor | XK01 | Students entity |
| Book listing by condition | Material + Info Record | MM01 + ME11 | Books + PricingConditions |
| Condition-based price | Pricing Conditions | ME11 | NEW=80%, GOOD=60%, WORN=40% of MRP |
| Preferred student seller | Source List | ME01 | SourceList entity |
| Buying request | Purchase Requisition | ME51N | Book Purchase Request |
| Agreement with student | Purchase Order | ME21N | PO issued to student |
| Books received | Goods Receipt | MIGO | GR mvt type 101 |
| Student gets paid | Invoice / MIRO | MIRO | Student Payment Invoice |

---

## 🚀 Quick Start (5 minutes, zero setup)

```bash
# 1. Extract the zip, open terminal in folder
node server.js

# 2. Open browser
# → http://localhost:4004
```

That's it. No npm install needed. Server seeds all data automatically.

### Full CAP Version (requires npm)
```bash
npm install
npm install -g @sap/cds-dk
cds deploy --to sqlite
npm run dev
# → http://localhost:4004
```

---

## 🧪 Run Tests

```bash
# Zero-dependency test (always works)
node test/test-book-resale.js

# Expected: 80/80 tests pass, 100% pass rate
```

---

## 🌐 Deploy to SAP BTP

```bash
# Prerequisites: BTP Trial account, CF CLI, mbt tool
npm install -g mbt
cf login -a https://api.cf.us10-001.hana.ondemand.com
mbt build
cf deploy mta_archives/campus-book-resale_1.0.0.mtar
```

---

## 📐 Condition Pricing Logic (Info Record ME11)

| Condition | Buy % of MRP | Resell % of MRP | Margin |
|-----------|-------------|-----------------|--------|
| NEW (📗)  | 80%         | 90%             | 10%    |
| GOOD (📙) | 60%         | 70%             | ~16.7% |
| WORN (📕) | 40%         | 50%             | 25%    |

---

## 📁 Project Structure

```
campus-book-resale/
├── db/schema.cds          CDS data model
├── db/data/               Seed CSVs
├── srv/                   CAP service (OData v4)
├── app/webapp/index.html  Full web UI
├── server.js              Zero-dependency standalone
├── test/                  80-assertion test suite
├── mta.yaml               BTP deployment
└── xs-security/           XSUAA roles
```

---

*Built with SAP CAP, OData v4, SQLite/HANA | Author: Abhijeet Naha | KIIT Bhubaneswar*
