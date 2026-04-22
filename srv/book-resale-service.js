const cds = require('@sap/cds');

// ── Condition pricing matrix (Info Record equivalent) ──────
const CONDITION_PRICING = {
  NEW:  { buyPct: 80, resellPct: 90 },
  GOOD: { buyPct: 60, resellPct: 70 },
  WORN: { buyPct: 40, resellPct: 50 }
};

module.exports = cds.service.impl(async function () {

  const {
    PurchaseRequests, PRItems,
    PurchaseOrders,   POItems,
    GoodsReceipts,    GRItems,
    Invoices,         InvoiceItems,
    Books, Students, PricingConditions,
    SourceList, ResaleInventory, AuditLog
  } = this.entities;

  // ── Helpers ──────────────────────────────────────────────
  const today = () => new Date().toISOString().split('T')[0];
  const addDays = (n) => { const d = new Date(); d.setDate(d.getDate()+n); return d.toISOString().split('T')[0]; };

  async function nextNum(prefix, entity, field) {
    const rows = await SELECT.from(entity).columns(field).orderBy(`${field} desc`).limit(1);
    if (!rows.length) return `${prefix}0001`;
    const num = parseInt(rows[0][field].replace(prefix,'')) + 1;
    return `${prefix}${String(num).padStart(4,'0')}`;
  }

  async function log(tx, docType, docNo, action, by, desc) {
    await tx.run(INSERT.into(AuditLog).entries({
      ID: cds.utils.uuid(), documentType: docType, documentNo: docNo,
      action, performedBy: by||'System', description: desc,
      timestamp: new Date()
    }));
  }

  function calcPrice(mrp, condition) {
    const p = CONDITION_PRICING[condition] || CONDITION_PRICING.GOOD;
    const buy     = Math.round((mrp * p.buyPct   / 100) * 100) / 100;
    const resell  = Math.round((mrp * p.resellPct / 100) * 100) / 100;
    const margin  = Math.round((resell - buy) * 100) / 100;
    const marginPct = Math.round((margin / buy) * 10000) / 100;
    return { buy, resell, margin, marginPct, buyPct: p.buyPct, resellPct: p.resellPct };
  }

  // ── Function: getInfoRecordPrice ─────────────────────────
  this.on('getInfoRecordPrice', async (req) => {
    const { bookId, condition } = req.data;
    const book = await SELECT.one.from(Books).where({ ID: bookId });
    if (!book) return req.error(404, 'Book not found');
    const p = calcPrice(book.mrp, condition);
    return { buyPrice: p.buy, resellPrice: p.resell, margin: p.margin,
             marginPct: p.marginPct, buyPercent: p.buyPct, resellPercent: p.resellPct };
  });

  // ── Function: getAutoSource ───────────────────────────────
  this.on('getAutoSource', async (req) => {
    const { bookId, condition } = req.data;
    const sources = await SELECT.from(SourceList)
      .where({ book_ID: bookId })
      .orderBy('priority asc');
    const match = sources.find(s => s.condition === condition || !condition) || sources[0];
    if (!match) return { studentId: null, studentName: 'No preferred source', studentCode: '', priority: 99, condition: '' };
    const student = await SELECT.one.from(Students).where({ ID: match.student_ID });
    return { studentId: student.ID, studentName: student.name,
             studentCode: student.studentCode, priority: match.priority, condition: match.condition };
  });

  // ── Action: createPR ─────────────────────────────────────
  this.on('createPR', async (req) => {
    const { requestedBy, purpose, semester, items } = req.data;
    if (!items || !items.length) return req.error(400, 'At least one book required');

    const tx = cds.transaction(req);
    const prNumber = await nextNum('BPR', PurchaseRequests, 'prNumber');
    const prId = cds.utils.uuid();
    let totalValue = 0;

    const prItems = items.map((item, idx) => {
      const tv = item.quantity * item.estimatedPrice;
      totalValue += tv;
      return {
        ID: cds.utils.uuid(), pr_ID: prId,
        lineItem: (idx+1)*10,
        book_ID: item.bookId,
        description: item.description,
        condition: item.condition,
        quantity: item.quantity,
        estimatedPrice: item.estimatedPrice,
        totalValue: tv, poQuantity: 0, status: 'OPEN'
      };
    });

    const pr = { ID: prId, prNumber, prDate: today(), requestedBy,
                 purpose, semester, status: 'PENDING', totalValue };
    await tx.run(INSERT.into(PurchaseRequests).entries(pr));
    for (const i of prItems) await tx.run(INSERT.into(PRItems).entries(i));
    await log(tx, 'BPR', prNumber, 'CREATED', requestedBy,
      `Book PR created — ${items.length} titles, total ₹${totalValue.toFixed(2)}`);
    return await tx.run(SELECT.one.from(PurchaseRequests).where({ ID: prId }));
  });

  // ── Action: approvePR ────────────────────────────────────
  this.on('approvePR', async (req) => {
    const pr = await SELECT.one.from(PurchaseRequests).where({ ID: req.params[0].ID });
    if (!pr) return req.error(404, 'PR not found');
    if (pr.status !== 'PENDING') return req.error(400, `PR is already ${pr.status}`);
    const { approvedBy, remarks } = req.data;
    const tx = cds.transaction(req);
    await tx.run(UPDATE(PurchaseRequests).set({ status:'APPROVED', approvedBy, approvedOn: today(), remarks }).where({ ID: pr.ID }));
    await log(tx, 'BPR', pr.prNumber, 'APPROVED', approvedBy, `PR approved by ${approvedBy}`);
    return await tx.run(SELECT.one.from(PurchaseRequests).where({ ID: pr.ID }));
  });

  this.on('rejectPR', async (req) => {
    const pr = await SELECT.one.from(PurchaseRequests).where({ ID: req.params[0].ID });
    if (!pr) return req.error(404, 'PR not found');
    const tx = cds.transaction(req);
    await tx.run(UPDATE(PurchaseRequests).set({ status:'REJECTED', remarks: req.data.remarks }).where({ ID: pr.ID }));
    await log(tx, 'BPR', pr.prNumber, 'REJECTED', 'Admin', `Rejected: ${req.data.remarks}`);
    return await tx.run(SELECT.one.from(PurchaseRequests).where({ ID: pr.ID }));
  });

  // ── Action: createPO ─────────────────────────────────────
  this.on('createPO', async (req) => {
    const { prId, studentId, collectDate, collectionPoint, createdByName, terms, items } = req.data;
    const pr = await SELECT.one.from(PurchaseRequests).where({ ID: prId });
    if (!pr) return req.error(404, 'PR not found');
    if (pr.status !== 'APPROVED') return req.error(400, 'PR must be APPROVED');
    const student = await SELECT.one.from(Students).where({ ID: studentId });
    if (!student) return req.error(404, 'Student not found');

    const tx = cds.transaction(req);
    const poNumber = await nextNum('BPO', PurchaseOrders, 'poNumber');
    const poId = cds.utils.uuid();
    let totalValue = 0;

    for (const item of items) {
      const tv = item.quantity * item.unitPrice;
      totalValue += tv;
      const pri = await SELECT.one.from(PRItems).where({ ID: item.prItemId });
      await tx.run(INSERT.into(POItems).entries({
        ID: cds.utils.uuid(), po_ID: poId,
        lineItem: items.indexOf(item)*10 + 10,
        book_ID: pri?.book_ID,
        prItem_ID: item.prItemId,
        description: pri?.description || '',
        condition: item.condition,
        quantity: item.quantity,
        unitPrice: item.unitPrice,
        totalValue: tv,
        grQuantity: 0,
        openQuantity: item.quantity,
        taxPercent: 0  // Books are GST exempt
      }));
      await tx.run(UPDATE(PRItems).set({ poQuantity: item.quantity, status: 'PO_CREATED' }).where({ ID: item.prItemId }));
    }

    const po = { ID: poId, poNumber, poDate: today(), student_ID: studentId,
                 collectDate, collectionPoint, status: 'OPEN', totalValue,
                 pr_ID: prId, grPosted: false, invoicePosted: false,
                 createdByName, terms: terms || 'Payment via UPI within 2 days of collection.' };
    await tx.run(INSERT.into(PurchaseOrders).entries(po));
    await tx.run(UPDATE(PurchaseRequests).set({ status: 'PO_CREATED' }).where({ ID: prId }));
    await log(tx, 'BPO', poNumber, 'CREATED', createdByName,
      `PO created from ${pr.prNumber} for student ${student.name}. Total ₹${totalValue.toFixed(2)}`);
    return await tx.run(SELECT.one.from(PurchaseOrders).where({ ID: poId }));
  });

  // ── Action: postGR ───────────────────────────────────────
  this.on('postGR', async (req) => {
    const { poId, grDate, receivedBy, remarks, items } = req.data;
    const po = await SELECT.one.from(PurchaseOrders).where({ ID: poId });
    if (!po) return req.error(404, 'PO not found');
    if (po.status === 'CANCELLED') return req.error(400, 'PO is cancelled');

    const tx = cds.transaction(req);
    const grNumber = await nextNum('BGR', GoodsReceipts, 'grNumber');
    const grId = cds.utils.uuid();
    let totalValue = 0;

    for (const [idx, item] of items.entries()) {
      const poi = await SELECT.one.from(POItems).where({ ID: item.poItemId });
      if (!poi) continue;
      const accepted = item.receivedQty - (item.rejectedQty || 0);
      const lineVal  = accepted * poi.unitPrice;
      totalValue += lineVal;

      await tx.run(INSERT.into(GRItems).entries({
        ID: cds.utils.uuid(), gr_ID: grId,
        lineItem: (idx+1)*10,
        poItem_ID: poi.ID, book_ID: poi.book_ID,
        description: poi.description,
        condition: item.condition || poi.condition,
        receivedQty: item.receivedQty,
        rejectedQty: item.rejectedQty || 0,
        acceptedQty: accepted,
        unitPrice: poi.unitPrice,
        totalValue: lineVal,
        conditionNotes: item.conditionNotes || ''
      }));

      // Update PO item quantities
      const newGRQty = (poi.grQuantity || 0) + accepted;
      await tx.run(UPDATE(POItems).set({
        grQuantity: newGRQty,
        openQuantity: Math.max(0, poi.quantity - newGRQty)
      }).where({ ID: poi.ID }));

      // Update book stock
      const book = await SELECT.one.from(Books).where({ ID: poi.book_ID });
      if (book) {
        await tx.run(UPDATE(Books).set({
          currentStock: (book.currentStock || 0) + accepted,
          totalPurchased: (book.totalPurchased || 0) + accepted
        }).where({ ID: poi.book_ID }));
      }

      // Add to Resale Inventory
      const b2 = await SELECT.one.from(Books).where({ ID: poi.book_ID });
      const cond = item.condition || poi.condition;
      const pricing = calcPrice(b2?.mrp || 0, cond);
      await tx.run(INSERT.into(ResaleInventory).entries({
        ID: cds.utils.uuid(),
        book_ID: poi.book_ID,
        condition: cond,
        quantity: accepted,
        purchasePrice: poi.unitPrice,
        resalePrice: pricing.resell,
        potentialMargin: (pricing.resell - poi.unitPrice) * accepted,
        source_ID: grId,
        status: 'AVAILABLE'
      }));
    }

    const gr = { ID: grId, grNumber, grDate: grDate || today(),
                 po_ID: poId, student_ID: po.student_ID,
                 receivedBy, remarks, status: 'POSTED',
                 movementType: '101', totalValue };
    await tx.run(INSERT.into(GoodsReceipts).entries(gr));
    await tx.run(UPDATE(PurchaseOrders).set({ grPosted: true, status: 'GR_POSTED' }).where({ ID: poId }));

    // Update student total sold
    const student = await SELECT.one.from(Students).where({ ID: po.student_ID });
    if (student) {
      const totalQty = items.reduce((s,i) => s + i.receivedQty - (i.rejectedQty||0), 0);
      await tx.run(UPDATE(Students).set({
        totalSold: (student.totalSold || 0) + totalQty
      }).where({ ID: student.ID }));
    }

    await log(tx, 'BGR', grNumber, 'POSTED', receivedBy,
      `Books received for ${po.poNumber}. Mvt Type 101. Total ₹${totalValue.toFixed(2)}`);
    return await tx.run(SELECT.one.from(GoodsReceipts).where({ ID: grId }));
  });

  // ── Action: postInvoice ──────────────────────────────────
  this.on('postInvoice', async (req) => {
    const { poId, grId, vendorInvoiceNo, invoiceDate, paymentMode, items, remarks } = req.data;
    const po = await SELECT.one.from(PurchaseOrders).where({ ID: poId });
    if (!po) return req.error(404, 'PO not found');
    if (!po.grPosted) return req.error(400, 'Goods Receipt must be posted first');

    const tx = cds.transaction(req);
    const invNumber = await nextNum('BINV', Invoices, 'invoiceNumber');
    const invId = cds.utils.uuid();
    let grossAmount = 0;
    let hasVariance = false;

    for (const [idx, item] of items.entries()) {
      const poi = await SELECT.one.from(POItems).where({ ID: item.poItemId });
      if (!poi) continue;
      const lineVal = item.invoicedQty * item.unitPrice;
      grossAmount += lineVal;
      const priceVariance = (item.unitPrice - poi.unitPrice) * item.invoicedQty;
      const qtyVariance   = item.invoicedQty - (poi.grQuantity || 0);
      let matchStatus = 'MATCHED';
      if (Math.abs(priceVariance) > 0.01) { matchStatus = 'PRICE_VARIANCE'; hasVariance = true; }
      if (Math.abs(qtyVariance)   > 0     && matchStatus === 'MATCHED') { matchStatus = 'QTY_VARIANCE'; hasVariance = true; }

      await tx.run(INSERT.into(InvoiceItems).entries({
        ID: cds.utils.uuid(), invoice_ID: invId,
        lineItem: (idx+1)*10,
        poItem_ID: poi.ID, book_ID: poi.book_ID,
        description: poi.description,
        condition: poi.condition,
        invoicedQty: item.invoicedQty,
        grQty: poi.grQuantity || 0,
        unitPrice: item.unitPrice,
        poUnitPrice: poi.unitPrice,
        totalValue: lineVal,
        priceVariance, matchStatus
      }));
    }

    const inv = {
      ID: invId, invoiceNumber: invNumber,
      invoiceDate: invoiceDate || today(),
      postingDate: today(),
      po_ID: poId, student_ID: po.student_ID,
      gr_ID: grId, vendorInvoiceNo,
      netAmount: grossAmount, taxAmount: 0,
      grossAmount, currency: 'INR',
      status: hasVariance ? 'BLOCKED' : 'PENDING',
      paymentDueDate: addDays(2),
      matchStatus: hasVariance ? 'VARIANCE' : 'MATCHED',
      varianceAmount: 0,
      paymentMode: paymentMode || 'UPI',
      accountingDoc: `BACC${invNumber.replace('BINV','')}`,
      remarks
    };
    await tx.run(INSERT.into(Invoices).entries(inv));
    await tx.run(UPDATE(PurchaseOrders).set({ invoicePosted: true, status: 'INVOICE_POSTED' }).where({ ID: poId }));
    await log(tx, 'BINV', invNumber, 'POSTED', 'Admin',
      `Student payment invoice posted. Match: ${inv.matchStatus}. Amount: ₹${grossAmount.toFixed(2)}`);
    return await tx.run(SELECT.one.from(Invoices).where({ ID: invId }));
  });

  // ── Action: approvePayment ───────────────────────────────
  this.on('approvePayment', async (req) => {
    const inv = await SELECT.one.from(Invoices).where({ ID: req.params[0].ID });
    if (!inv) return req.error(404, 'Invoice not found');
    const { paymentMode } = req.data;
    const tx = cds.transaction(req);
    await tx.run(UPDATE(Invoices).set({ status: 'PAID', paymentMode: paymentMode || inv.paymentMode }).where({ ID: inv.ID }));
    // Update student earnings
    const student = await SELECT.one.from(Students).where({ ID: inv.student_ID });
    if (student) {
      await tx.run(UPDATE(Students).set({
        totalEarned: parseFloat(student.totalEarned || 0) + parseFloat(inv.grossAmount)
      }).where({ ID: student.ID }));
    }
    await log(tx, 'BINV', inv.invoiceNumber, 'PAID', 'Admin',
      `Payment of ₹${inv.grossAmount} sent to student via ${paymentMode || inv.paymentMode}`);
    return await tx.run(SELECT.one.from(Invoices).where({ ID: inv.ID }));
  });

  // ── Function: getDashboardStats ──────────────────────────
  this.on('getDashboardStats', async () => {
    const [prs, pos, grs, invs, books, students] = await Promise.all([
      SELECT.from(PurchaseRequests),
      SELECT.from(PurchaseOrders),
      SELECT.from(GoodsReceipts),
      SELECT.from(Invoices),
      SELECT.from(Books),
      SELECT.from(Students)
    ]);
    const inventory = await SELECT.from(ResaleInventory);
    const totalSpend = invs.filter(i=>i.status==='PAID').reduce((s,i)=>s+parseFloat(i.grossAmount||0),0);
    const resaleValue = inventory.filter(i=>i.status==='AVAILABLE').reduce((s,i)=>s+parseFloat(i.resalePrice||0)*parseInt(i.quantity||0),0);
    const purchasedVal = inventory.reduce((s,i)=>s+parseFloat(i.purchasePrice||0)*parseInt(i.quantity||0),0);
    return {
      totalPRs: prs.length,
      pendingPRs: prs.filter(p=>p.status==='PENDING').length,
      totalPOs: pos.length,
      totalGRs: grs.length,
      pendingPayments: invs.filter(i=>i.status==='PENDING').length,
      totalBooksIn: grs.reduce((s,g)=>s+1,0),
      totalSpend,
      totalResaleValue: resaleValue,
      grossProfit: resaleValue - purchasedVal,
      activeStudents: students.filter(s=>s.status==='ACTIVE').length
    };
  });

  // ── Function: getDocumentFlow ────────────────────────────
  this.on('getDocumentFlow', async (req) => {
    const { poId } = req.data;
    const po = await SELECT.one.from(PurchaseOrders).where({ ID: poId });
    if (!po) return [];
    const flow = [];
    if (po.pr_ID) {
      const pr = await SELECT.one.from(PurchaseRequests).where({ ID: po.pr_ID });
      if (pr) flow.push({ step:'Book Purchase Request', documentNo:pr.prNumber, date:pr.prDate, status:pr.status, value:pr.totalValue, description:`Raised by ${pr.requestedBy}` });
    }
    const student = await SELECT.one.from(Students).where({ ID: po.student_ID });
    flow.push({ step:'Purchase Order', documentNo:po.poNumber, date:po.poDate, status:po.status, value:po.totalValue, description:`Student: ${student?.name || '—'}` });
    const grs = await SELECT.from(GoodsReceipts).where({ po_ID: poId });
    for (const gr of grs) flow.push({ step:'Goods Receipt', documentNo:gr.grNumber, date:gr.grDate, status:gr.status, value:gr.totalValue, description:`Received by ${gr.receivedBy} — mvt 101` });
    const invs = await SELECT.from(Invoices).where({ po_ID: poId });
    for (const inv of invs) flow.push({ step:'Student Payment', documentNo:inv.invoiceNumber, date:inv.invoiceDate, status:inv.status, value:inv.grossAmount, description:`Match: ${inv.matchStatus} — via ${inv.paymentMode}` });
    return flow;
  });

  // ── Function: getProfitReport ────────────────────────────
  this.on('getProfitReport', async () => {
    const inventory = await SELECT.from(ResaleInventory);
    const report = [];
    for (const item of inventory) {
      const book = await SELECT.one.from(Books).where({ ID: item.book_ID });
      report.push({
        bookTitle: book?.title || '—',
        condition: item.condition,
        qty: item.quantity,
        buyPrice: item.purchasePrice,
        resalePrice: item.resalePrice,
        margin: item.resalePrice - item.purchasePrice,
        totalProfit: (item.resalePrice - item.purchasePrice) * item.quantity
      });
    }
    return report;
  });
});
