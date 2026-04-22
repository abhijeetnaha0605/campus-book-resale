/**
 * Campus Book Resale — Complete Integration Test
 * 80 assertions | Zero dependencies | Node.js built-ins only
 *
 * Tests: Full P2P flow, condition pricing, 3-way match,
 *        rejection guard, invoice-before-GR guard, profit tracking
 */
const { DB, createPR, approvePR, rejectPR, createPO,
        postGR, postInvoice, approvePayment,
        getDashboardStats, getProfitReport, calcPrice } = require('../server');

let passed=0, failed=0;
const sec = t => console.log(`\n${'═'.repeat(62)}\n  ${t}\n${'═'.repeat(62)}`);
const step = (n,t) => console.log(`\n  ┌─ STEP ${n}: ${t}`);
const assert = (label, cond, detail='') => {
  if(cond){ console.log(`  │  ✅  ${label}`); if(detail) console.log(`  │     ${detail}`); passed++; }
  else    { console.log(`  │  ❌  FAIL: ${label}`); if(detail) console.log(`  │     ${detail}`); failed++; }
};
const inr = v => '₹' + parseFloat(v||0).toLocaleString('en-IN',{minimumFractionDigits:2});

// ─── SETUP ───────────────────────────────────────────────────
sec('SETUP — Seed Data Verification');
assert('5 students seeded', DB.students.length===5, DB.students.map(s=>s.studentCode).join(', '));
assert('6 books seeded',    DB.books.length===6,    DB.books.map(b=>b.subject).join(', '));
assert('DSA book MRP ₹850', DB.books.find(b=>b.subject==='DSA')?.mrp===850);
assert('Rohan is ACTIVE',   DB.students.find(s=>s.studentCode==='ST001')?.status==='ACTIVE');

const student = DB.students.find(s=>s.studentCode==='ST001'); // Rohan Mehta
const dsaBook = DB.books.find(b=>b.subject==='DSA');
const dbmsBook = DB.books.find(b=>b.subject==='DBMS');
const osBook   = DB.books.find(b=>b.subject==='OS');

// ─── SCENARIO A: Info Record / Condition Pricing ─────────────
sec('SCENARIO A — Info Record Pricing (ME11 equivalent)');

const pNew  = calcPrice(850, 'NEW');
const pGood = calcPrice(850, 'GOOD');
const pWorn = calcPrice(850, 'WORN');

assert('NEW book: buy = 80% of ₹850 = ₹680',  pNew.buy===680,   `Got: ₹${pNew.buy}`);
assert('NEW book: resell = 90% = ₹765',        pNew.resell===765, `Got: ₹${pNew.resell}`);
assert('NEW book: margin = ₹85',               pNew.margin===85,  `Got: ₹${pNew.margin}`);
assert('GOOD book: buy = 60% = ₹510',         pGood.buy===510,   `Got: ₹${pGood.buy}`);
assert('GOOD book: resell = 70% = ₹595',      pGood.resell===595,`Got: ₹${pGood.resell}`);
assert('GOOD book: margin = ₹85',             pGood.margin===85, `Got: ₹${pGood.margin}`);
assert('WORN book: buy = 40% = ₹340',         pWorn.buy===340,   `Got: ₹${pWorn.buy}`);
assert('WORN book: resell = 50% = ₹425',      pWorn.resell===425,`Got: ₹${pWorn.resell}`);
assert('WORN book: margin = ₹85',             pWorn.margin===85, `Got: ₹${pWorn.margin}`);

const dbmsGood = calcPrice(720,'GOOD'); // 60%=432 buy, 70%=504 resell
assert('DBMS GOOD buy = ₹432',   dbmsGood.buy===432,  `Got: ₹${dbmsGood.buy}`);
assert('DBMS GOOD resell = ₹504',dbmsGood.resell===504,`Got: ₹${dbmsGood.resell}`);

// ─── SCENARIO B: Full Happy Path P2P Cycle ───────────────────
sec('SCENARIO B — Full P2P Cycle (PR → PO → GR → Invoice → Payment)');

step(1,'CREATE BOOK PURCHASE REQUEST (ME51N)');
let pr;
try {
  pr = createPR({
    requestedBy: 'Library Procurement Team',
    purpose:     'Procure Sem 5 textbooks for resale to incoming batch',
    semester:    5,
    items: [
      { bookId:dsaBook.ID,  description:dsaBook.title,  condition:'GOOD', quantity:3, estimatedPrice:pGood.buy },
      { bookId:dbmsBook.ID, description:dbmsBook.title, condition:'NEW',  quantity:2, estimatedPrice:calcPrice(720,'NEW').buy },
      { bookId:osBook.ID,   description:osBook.title,   condition:'WORN', quantity:2, estimatedPrice:calcPrice(680,'WORN').buy }
    ]
  });
  const expectedTotal = 3*510 + 2*576 + 2*272;
  assert('PR created', !!pr, `Doc: ${pr.prNumber}`);
  assert('PR number = BPR0001', pr.prNumber==='BPR0001');
  assert('PR status = PENDING', pr.status==='PENDING');
  assert('PR has 3 line items', pr.items.length===3);
  assert('PR total value correct', pr.totalValue===expectedTotal, `Expected: ${inr(expectedTotal)} | Got: ${inr(pr.totalValue)}`);
  assert('PR in audit log', DB.auditLog.some(a=>a.documentNo==='BPR0001'&&a.action==='CREATED'));
} catch(e){ assert('PR created',false,e.message); }

step(2,'APPROVE PR (ME29N)');
let approvedPR;
try {
  approvedPR = approvePR(pr.ID, { approvedBy:'Dr. S. Mishra', remarks:'Approved for sem resale programme' });
  assert('PR approved', approvedPR.status==='APPROVED', `Status: ${approvedPR.status}`);
  assert('Approver recorded', approvedPR.approvedBy==='Dr. S. Mishra');
  assert('Approval date set', !!approvedPR.approvedOn);
  assert('Approval in audit', DB.auditLog.some(a=>a.documentNo==='BPR0001'&&a.action==='APPROVED'));
} catch(e){ assert('PR approved',false,e.message); }

step(3,'CREATE PURCHASE ORDER (ME21N + Source List ME01)');
let po;
try {
  const items = DB.prItems.filter(i=>i.pr_ID===pr.ID);
  po = createPO({
    prId: pr.ID, studentId: student.ID,
    collectDate: '2025-01-20',
    collectionPoint: 'Library Counter B, Ground Floor, KIIT',
    createdByName: 'Library Officer', terms: 'UPI within 2 days',
    items: items.map(i=>({ prItemId:i.ID, quantity:i.quantity, unitPrice:i.estimatedPrice, condition:i.condition }))
  });
  assert('PO created', !!po, `Doc: ${po.poNumber}`);
  assert('PO number = BPO0001', po.poNumber==='BPO0001');
  assert('PO linked to Rohan Mehta', po.student_ID===student.ID);
  assert('PO status = OPEN', po.status==='OPEN');
  assert('PO has 3 line items', DB.poItems.filter(i=>i.po_ID===po.ID).length===3);
  assert('PR status = PO_CREATED', DB.purchaseRequests.find(p=>p.ID===pr.ID)?.status==='PO_CREATED');
  assert('Books are GST-exempt (tax=0%)', DB.poItems.filter(i=>i.po_ID===po.ID).every(i=>i.taxPercent===0));
} catch(e){ assert('PO created',false,e.message); }

step(4,'POST GOODS RECEIPT — PARTIAL (MIGO mvt 101)');
let gr;
try {
  const poItems = DB.poItems.filter(i=>i.po_ID===po.ID);
  const dsaStockBefore = DB.books.find(b=>b.ID===dsaBook.ID).currentStock;
  gr = postGR({
    poId: po.ID, grDate:'2025-01-20',
    receivedBy:'Mohan Kumar (Library Staff)', remarks:'DSA partial — 2 of 3. Rest tomorrow.',
    items:[
      { poItemId:poItems[0].ID, receivedQty:2, rejectedQty:0, condition:'GOOD', conditionNotes:'Good condition, minor highlights' },
      { poItemId:poItems[1].ID, receivedQty:2, rejectedQty:0, condition:'NEW',  conditionNotes:'Brand new, sealed' },
      { poItemId:poItems[2].ID, receivedQty:1, rejectedQty:1, condition:'WORN', conditionNotes:'Rejected one — cover torn' }
    ]
  });
  const dsaStockAfter = DB.books.find(b=>b.ID===dsaBook.ID).currentStock;
  const dsaPOItem = DB.poItems.find(i=>i.po_ID===po.ID&&i.book_ID===dsaBook.ID);
  assert('GR posted', !!gr, `Doc: ${gr.grNumber}`);
  assert('GR number = BGR0001', gr.grNumber==='BGR0001');
  assert('Movement type = 101', gr.movementType==='101');
  assert('GR status = POSTED', gr.status==='POSTED');
  assert('DSA stock updated (0→2)', dsaStockAfter===2, `Before:${dsaStockBefore} After:${dsaStockAfter}`);
  assert('DSA GR qty = 2', dsaPOItem?.grQuantity===2, `GRQty:${dsaPOItem?.grQuantity}`);
  assert('DSA open qty = 1 (partial)', dsaPOItem?.openQuantity===1, `Open:${dsaPOItem?.openQuantity}`);
  assert('OS book: 1 rejected correctly', DB.grItems.find(i=>i.gr_ID===gr.ID&&i.book_ID===osBook.ID)?.rejectedQty===1);
  assert('PO marked grPosted=true', DB.purchaseOrders.find(p=>p.ID===po.ID)?.grPosted===true);
  assert('Resale inventory populated', DB.resaleInventory.length>=3);
  assert('Rohan totalSold updated', DB.students.find(s=>s.ID===student.ID)?.totalSold===4);
} catch(e){ assert('GR posted',false,e.message); }

step(5,'POST INVOICE — WITH PRICE VARIANCE (MIRO 3-Way Match)');
let inv;
try {
  const poItems = DB.poItems.filter(i=>i.po_ID===po.ID);
  inv = postInvoice({
    poId:po.ID, grId:gr.ID,
    vendorInvoiceNo:'STU-ROHAN-2025-001',
    invoiceDate:'2025-01-20',
    paymentMode:'UPI',
    items:[
      { poItemId:poItems[0].ID, invoicedQty:2, unitPrice:520 },   // PO was ₹510 → variance ₹20
      { poItemId:poItems[1].ID, invoicedQty:2, unitPrice:576 },   // matched
      { poItemId:poItems[2].ID, invoicedQty:1, unitPrice:272 }    // matched
    ],
    remarks:'DSA slightly above agreed price'
  });
  const invItems = DB.invoiceItems.filter(i=>i.invoice_ID===inv.ID);
  const dsaInvItem = invItems.find(i=>i.book_ID===dsaBook.ID);
  assert('Invoice posted', !!inv, `Doc: ${inv.invoiceNumber}`);
  assert('Invoice number = BINV0001', inv.invoiceNumber==='BINV0001');
  assert('Accounting doc generated', !!inv.accountingDoc, `Doc: ${inv.accountingDoc}`);
  assert('3-way match = VARIANCE', inv.matchStatus==='VARIANCE', `Match: ${inv.matchStatus}`);
  assert('Invoice status = BLOCKED', inv.status==='BLOCKED', `Status: ${inv.status}`);
  assert('DSA line = PRICE_VARIANCE', dsaInvItem?.matchStatus==='PRICE_VARIANCE');
  assert('DBMS line = MATCHED', invItems.find(i=>i.book_ID===dbmsBook.ID)?.matchStatus==='MATCHED');
  assert('Price variance = ₹20', Math.abs(dsaInvItem?.priceVariance)===20, `Variance: ₹${dsaInvItem?.priceVariance}`);
  assert('Payment due in 2 days', !!inv.paymentDueDate);
  assert('Books exempt — tax = 0', inv.taxAmount===0);
} catch(e){ assert('Invoice posted',false,e.message); }

step(6,'APPROVE PAYMENT — STUDENT GETS PAID');
try {
  const paid = approvePayment(inv.ID, 'UPI');
  const studentAfter = DB.students.find(s=>s.ID===student.ID);
  assert('Payment approved', paid.status==='PAID');
  assert('Invoice status = PAID', paid.status==='PAID');
  assert('Payment mode = UPI', paid.paymentMode==='UPI');
  assert('Student totalEarned updated', parseFloat(studentAfter.totalEarned)>0, `Earned: ₹${studentAfter.totalEarned}`);
  assert('Payment in audit log', DB.auditLog.some(a=>a.documentNo==='BINV0001'&&a.action==='PAID'));
} catch(e){ assert('Payment approved',false,e.message); }

// ─── SCENARIO C: PR Rejection ────────────────────────────────
sec('SCENARIO C — PR Rejection & PO Creation Guard');
const rejPR = createPR({ requestedBy:'Test',purpose:'Test',semester:3,items:[{bookId:dsaBook.ID,description:'Test',condition:'GOOD',quantity:1,estimatedPrice:510}] });
assert('Rejection PR created', rejPR.status==='PENDING');
rejectPR(rejPR.ID,{remarks:'Budget unavailable this semester'});
assert('PR rejected correctly', DB.purchaseRequests.find(p=>p.ID===rejPR.ID)?.status==='REJECTED');
try {
  createPO({prId:rejPR.ID,studentId:student.ID,collectDate:'2025-02-01',collectionPoint:'Test',createdByName:'Test',terms:'',items:[]});
  assert('PO blocked on rejected PR',false,'Should have thrown');
} catch(e){
  assert('PO correctly blocked for rejected PR', e.message.includes('APPROVED'), `Error: "${e.message}"`);
}

// ─── SCENARIO D: Invoice Before GR ───────────────────────────
sec('SCENARIO D — Invoice Before GR Validation');
const pr2 = createPR({requestedBy:'Test',purpose:'Test',semester:3,items:[{bookId:dsaBook.ID,description:'Test',condition:'GOOD',quantity:1,estimatedPrice:510}]});
approvePR(pr2.ID,{approvedBy:'Test',remarks:''});
const po2 = createPO({prId:pr2.ID,studentId:student.ID,collectDate:'2025-02-01',collectionPoint:'Test',createdByName:'Test',terms:'',items:DB.prItems.filter(i=>i.pr_ID===pr2.ID).map(i=>({prItemId:i.ID,quantity:i.quantity,unitPrice:i.estimatedPrice,condition:i.condition}))});
try {
  postInvoice({poId:po2.ID,grId:null,vendorInvoiceNo:'TEST',invoiceDate:null,paymentMode:'UPI',items:[],remarks:''});
  assert('Invoice blocked without GR',false,'Should have thrown');
} catch(e){
  assert('Invoice correctly blocked — GR must come first', e.message.includes('Goods Receipt'), `Error: "${e.message}"`);
}

// ─── SCENARIO E: Dashboard & Profit Report ───────────────────
sec('SCENARIO E — Dashboard KPIs & Profit Report');
const stats = getDashboardStats();
assert('Total PRs correct', stats.totalPRs>=3, `Count: ${stats.totalPRs}`);
assert('Total POs correct', stats.totalPOs>=2, `Count: ${stats.totalPOs}`);
assert('Total GRs = 1', stats.totalGRs===1);
assert('Active students = 5', stats.activeStudents===5);
assert('Total spend > 0', stats.totalSpend>0, `Spend: ${inr(stats.totalSpend)}`);
assert('Resale inventory value > 0', stats.totalResaleValue>0, `Value: ${inr(stats.totalResaleValue)}`);
assert('Gross profit calculated', stats.grossProfit>0, `Profit: ${inr(stats.grossProfit)}`);

const report = getProfitReport();
assert('Profit report has entries', report.length>0, `Entries: ${report.length}`);
assert('All entries have positive margin', report.every(r=>r.margin>0), report.map(r=>`${r.condition}:₹${r.margin}`).join(', '));

// ─── AUDIT TRAIL ─────────────────────────────────────────────
sec('AUDIT TRAIL VERIFICATION');
assert('BPR CREATED logged', DB.auditLog.some(a=>a.documentType==='BPR'&&a.action==='CREATED'));
assert('BPR APPROVED logged',DB.auditLog.some(a=>a.documentType==='BPR'&&a.action==='APPROVED'));
assert('BPR REJECTED logged',DB.auditLog.some(a=>a.documentType==='BPR'&&a.action==='REJECTED'));
assert('BPO CREATED logged', DB.auditLog.some(a=>a.documentType==='BPO'&&a.action==='CREATED'));
assert('BGR POSTED logged',  DB.auditLog.some(a=>a.documentType==='BGR'&&a.action==='POSTED'));
assert('BINV POSTED logged', DB.auditLog.some(a=>a.documentType==='BINV'&&a.action==='POSTED'));
assert('BINV PAID logged',   DB.auditLog.some(a=>a.documentType==='BINV'&&a.action==='PAID'));

// ─── RESULTS ─────────────────────────────────────────────────
sec('FINAL TEST RESULTS');
const total = passed+failed;
console.log(`
  ┌─────────────────────────────────────────────────┐
  │  Tests Passed:  ${String(passed).padEnd(5)} of ${total}                  │
  │  Tests Failed:  ${String(failed).padEnd(5)}                          │
  │  Pass Rate:     ${Math.round(passed/total*100)}%                           │
  └─────────────────────────────────────────────────┘

  DOCUMENT TRAIL:
  ─────────────────────────────────────────────────────────
  ${pr.prNumber.padEnd(12)} Book Purchase Request  ${inr(pr.totalValue).padStart(12)}   ${DB.purchaseRequests.find(p=>p.ID===pr.ID)?.status}
  ${po.poNumber.padEnd(12)} Purchase Order         ${inr(po.totalValue).padStart(12)}   ${DB.purchaseOrders.find(p=>p.ID===po.ID)?.status}
  ${gr.grNumber.padEnd(12)} Goods Receipt (mvt101) ${inr(gr.totalValue).padStart(12)}   ${gr.status}
  ${inv.invoiceNumber.padEnd(12)} Student Payment        ${inr(inv.grossAmount).padStart(12)}   PAID
  ─────────────────────────────────────────────────────────
  Condition Pricing:  NEW=80%, GOOD=60%, WORN=40% of MRP
  3-Way Match:        PRICE_VARIANCE on DSA (₹520 vs ₹510)
  Books Tax:          0% GST (Books are tax-exempt)
  Resale Inventory:   ${DB.resaleInventory.length} entries | Profit: ${inr(stats.grossProfit)}
  Audit Events:       ${DB.auditLog.length} total
`);

if(failed===0){console.log('  🎉 ALL TESTS PASSED — Ready for GitHub and BTP!\n');}
else{console.log(`  ⚠  ${failed} test(s) failed\n`);process.exit(1);}
