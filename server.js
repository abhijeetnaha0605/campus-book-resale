/**
 * Campus Book Resale System — Standalone Server
 * Zero npm dependencies — pure Node.js built-ins
 * Run: node server.js  →  open http://localhost:4004
 */
const http = require('http'), crypto = require('crypto'),
      url  = require('url'),  fs   = require('fs'),
      path = require('path');
const PORT = 4004;

// ── Condition pricing (Info Record logic) ─────────────────
const COND = { NEW:{buy:80,resell:90}, GOOD:{buy:60,resell:70}, WORN:{buy:40,resell:50} };
function calcPrice(mrp, cond) {
  const p = COND[cond]||COND.GOOD;
  const buy = Math.round(mrp*p.buy/100*100)/100;
  const resell = Math.round(mrp*p.resell/100*100)/100;
  return { buy, resell, margin: Math.round((resell-buy)*100)/100,
           marginPct: Math.round((resell-buy)/buy*10000)/100, buyPct:p.buy, resellPct:p.resell };
}

// ── In-memory DB ──────────────────────────────────────────
const DB = { students:[], books:[], purchaseRequests:[], prItems:[],
             purchaseOrders:[], poItems:[], goodsReceipts:[], grItems:[],
             invoices:[], invoiceItems:[], resaleInventory:[], auditLog:[] };

const uid = () => crypto.randomUUID();
const today = () => new Date().toISOString().split('T')[0];
const addDays = n => { const d=new Date(); d.setDate(d.getDate()+n); return d.toISOString().split('T')[0]; };

function nextNum(prefix, arr, f) {
  if(!arr.length) return `${prefix}0001`;
  const max = Math.max(...arr.map(r=>parseInt((r[f]||'').replace(prefix,''))||0));
  return `${prefix}${String(max+1).padStart(4,'0')}`;
}
function audit(dt,dn,ac,by,desc) {
  DB.auditLog.unshift({ ID:uid(), documentType:dt, documentNo:dn, action:ac,
    performedBy:by||'System', description:desc, createdAt:new Date().toISOString() });
}

// ── Seed ──────────────────────────────────────────────────
function seed() {
  DB.students = [
    { ID:uid(),studentCode:'ST001',name:'Rohan Mehta',rollNumber:'22CS001',email:'rohan@kiit.ac.in',phone:'9876500001',department:'Computer Science',semester:6,totalSold:0,totalEarned:0,rating:4.8,status:'ACTIVE' },
    { ID:uid(),studentCode:'ST002',name:'Sneha Patel',rollNumber:'22CS045',email:'sneha@kiit.ac.in',phone:'9876500002',department:'Computer Science',semester:6,totalSold:0,totalEarned:0,rating:4.9,status:'ACTIVE' },
    { ID:uid(),studentCode:'ST003',name:'Arjun Das',rollNumber:'21EC012',email:'arjun@kiit.ac.in',phone:'9876500003',department:'Electronics',semester:7,totalSold:0,totalEarned:0,rating:4.7,status:'ACTIVE' },
    { ID:uid(),studentCode:'ST004',name:'Priya Singh',rollNumber:'22ME034',email:'priya@kiit.ac.in',phone:'9876500004',department:'Mechanical',semester:5,totalSold:0,totalEarned:0,rating:5.0,status:'ACTIVE' },
    { ID:uid(),studentCode:'ST005',name:'Rahul Borah',rollNumber:'21CS078',email:'rahul@kiit.ac.in',phone:'9876500005',department:'Computer Science',semester:7,totalSold:0,totalEarned:0,rating:4.6,status:'ACTIVE' }
  ];
  DB.books = [
    { ID:uid(),isbn:'978-0-13-468599-1',title:'Data Structures & Algorithms',author:'Cormen / Leiserson',subject:'DSA',semester:3,department:'Computer Science',mrp:850,currentStock:0,totalPurchased:0,totalResold:0,status:'ACTIVE' },
    { ID:uid(),isbn:'978-0-07-063338-1',title:'Database Management Systems',author:'Ramakrishnan & Gehrke',subject:'DBMS',semester:4,department:'Computer Science',mrp:720,currentStock:0,totalPurchased:0,totalResold:0,status:'ACTIVE' },
    { ID:uid(),isbn:'978-93-5274-072-1',title:'Operating System Concepts',author:'Silberschatz & Galvin',subject:'OS',semester:5,department:'Computer Science',mrp:680,currentStock:0,totalPurchased:0,totalResold:0,status:'ACTIVE' },
    { ID:uid(),isbn:'978-0-13-235088-4',title:'Computer Networks',author:'Tanenbaum',subject:'CN',semester:5,department:'Computer Science',mrp:950,currentStock:0,totalPurchased:0,totalResold:0,status:'ACTIVE' },
    { ID:uid(),isbn:'978-93-325-4642-0',title:'Engineering Mathematics Vol 2',author:'B.S. Grewal',subject:'Math',semester:3,department:'All Departments',mrp:580,currentStock:0,totalPurchased:0,totalResold:0,status:'ACTIVE' },
    { ID:uid(),isbn:'978-0-13-110362-7',title:'The C Programming Language',author:'Kernighan & Ritchie',subject:'C Programming',semester:2,department:'Computer Science',mrp:450,currentStock:0,totalPurchased:0,totalResold:0,status:'ACTIVE' }
  ];
  console.log(`[DB] Seeded ${DB.students.length} students, ${DB.books.length} books`);
}

// ── Business Logic ────────────────────────────────────────
function createPR({requestedBy, purpose, semester, items}) {
  if(!items||!items.length) throw new Error('At least one book required');
  const prNum = nextNum('BPR', DB.purchaseRequests, 'prNumber');
  const prId = uid(); let totalValue = 0;
  const prItems = items.map((item,idx) => {
    const tv = item.quantity * item.estimatedPrice; totalValue += tv;
    const i = { ID:uid(), pr_ID:prId, lineItem:(idx+1)*10, book_ID:item.bookId,
                description:item.description, condition:item.condition,
                quantity:item.quantity, estimatedPrice:item.estimatedPrice,
                totalValue:tv, poQuantity:0, status:'OPEN' };
    DB.prItems.push(i); return i;
  });
  const pr = { ID:prId, prNumber:prNum, prDate:today(), requestedBy, purpose,
               semester, status:'PENDING', totalValue, createdAt:new Date().toISOString() };
  DB.purchaseRequests.push(pr);
  audit('BPR',prNum,'CREATED',requestedBy,`Book PR created — ${items.length} titles, ₹${totalValue.toFixed(2)}`);
  return {...pr, items:prItems};
}

function approvePR(prId, {approvedBy, remarks}) {
  const pr = DB.purchaseRequests.find(p=>p.ID===prId);
  if(!pr) throw new Error('PR not found');
  if(pr.status!=='PENDING') throw new Error(`PR is already ${pr.status}`);
  pr.status='APPROVED'; pr.approvedBy=approvedBy; pr.approvedOn=today(); pr.remarks=remarks;
  audit('BPR',pr.prNumber,'APPROVED',approvedBy,`PR approved by ${approvedBy}`);
  return pr;
}

function rejectPR(prId, {remarks}) {
  const pr = DB.purchaseRequests.find(p=>p.ID===prId);
  if(!pr) throw new Error('PR not found');
  pr.status='REJECTED'; pr.remarks=remarks;
  audit('BPR',pr.prNumber,'REJECTED','Admin',`Rejected: ${remarks}`);
  return pr;
}

function createPO({prId, studentId, collectDate, collectionPoint, createdByName, terms, items}) {
  const pr = DB.purchaseRequests.find(p=>p.ID===prId);
  if(!pr) throw new Error('PR not found');
  if(pr.status!=='APPROVED') throw new Error('PR must be APPROVED');
  const student = DB.students.find(s=>s.ID===studentId);
  if(!student) throw new Error('Student not found');
  const poNum = nextNum('BPO', DB.purchaseOrders, 'poNumber');
  const poId = uid(); let totalValue = 0;
  items.forEach((item,idx) => {
    const pri = DB.prItems.find(p=>p.ID===item.prItemId);
    const tv = item.quantity * item.unitPrice; totalValue += tv;
    const poi = { ID:uid(), po_ID:poId, lineItem:(idx+1)*10, book_ID:pri?.book_ID,
                  prItem_ID:item.prItemId, description:pri?.description||'',
                  condition:item.condition, quantity:item.quantity,
                  unitPrice:item.unitPrice, totalValue:tv, grQuantity:0,
                  openQuantity:item.quantity, taxPercent:0 };
    DB.poItems.push(poi);
    if(pri) { pri.poQuantity=item.quantity; pri.status='PO_CREATED'; }
  });
  const po = { ID:poId, poNumber:poNum, poDate:today(), student_ID:studentId,
               collectDate, collectionPoint, status:'OPEN', totalValue,
               pr_ID:prId, grPosted:false, invoicePosted:false, createdByName,
               terms:terms||'Payment via UPI within 2 days.', createdAt:new Date().toISOString() };
  DB.purchaseOrders.push(po);
  pr.status='PO_CREATED';
  audit('BPO',poNum,'CREATED',createdByName,`PO for ${student.name}. ₹${totalValue.toFixed(2)}`);
  return {...po, student, items: DB.poItems.filter(i=>i.po_ID===poId)};
}

function postGR({poId, grDate, receivedBy, remarks, items}) {
  const po = DB.purchaseOrders.find(p=>p.ID===poId);
  if(!po) throw new Error('PO not found');
  if(po.status==='CANCELLED') throw new Error('PO cancelled');
  const grNum = nextNum('BGR', DB.goodsReceipts, 'grNumber');
  const grId = uid(); let totalValue = 0;
  const grItems = items.map((item,idx) => {
    const poi = DB.poItems.find(p=>p.ID===item.poItemId);
    if(!poi) return null;
    const accepted = item.receivedQty - (item.rejectedQty||0);
    const lineVal = accepted * poi.unitPrice; totalValue += lineVal;
    poi.grQuantity = (poi.grQuantity||0)+accepted;
    poi.openQuantity = Math.max(0, poi.quantity - poi.grQuantity);
    const book = DB.books.find(b=>b.ID===poi.book_ID);
    if(book) { book.currentStock=(book.currentStock||0)+accepted; book.totalPurchased=(book.totalPurchased||0)+accepted; }
    const cond = item.condition||poi.condition;
    const pricing = book ? calcPrice(book.mrp, cond) : {resell:0};
    DB.resaleInventory.push({ ID:uid(), book_ID:poi.book_ID, condition:cond, quantity:accepted,
      purchasePrice:poi.unitPrice, resalePrice:pricing.resell,
      potentialMargin:(pricing.resell-poi.unitPrice)*accepted, source_ID:grId, status:'AVAILABLE' });
    const gri = { ID:uid(), gr_ID:grId, lineItem:(idx+1)*10, poItem_ID:poi.ID, book_ID:poi.book_ID,
                  description:poi.description, condition:cond, receivedQty:item.receivedQty,
                  rejectedQty:item.rejectedQty||0, acceptedQty:accepted,
                  unitPrice:poi.unitPrice, totalValue:lineVal, conditionNotes:item.conditionNotes||'' };
    DB.grItems.push(gri); return gri;
  }).filter(Boolean);
  const gr = { ID:grId, grNumber:grNum, grDate:grDate||today(), po_ID:poId,
               student_ID:po.student_ID, receivedBy, remarks, status:'POSTED',
               movementType:'101', totalValue, createdAt:new Date().toISOString() };
  DB.goodsReceipts.push(gr);
  po.grPosted=true; po.status='GR_POSTED';
  const student = DB.students.find(s=>s.ID===po.student_ID);
  if(student) student.totalSold=(student.totalSold||0)+grItems.reduce((s,i)=>s+i.acceptedQty,0);
  audit('BGR',grNum,'POSTED',receivedBy,`Books received for ${po.poNumber}. Mvt 101. ₹${totalValue.toFixed(2)}`);
  return {...gr, items:grItems};
}

function postInvoice({poId, grId, vendorInvoiceNo, invoiceDate, paymentMode, items, remarks}) {
  const po = DB.purchaseOrders.find(p=>p.ID===poId);
  if(!po) throw new Error('PO not found');
  if(!po.grPosted) throw new Error('Goods Receipt must be posted first');
  const invNum = nextNum('BINV', DB.invoices, 'invoiceNumber');
  const invId = uid(); let grossAmount=0; let hasVariance=false;
  const invItems = items.map((item,idx) => {
    const poi = DB.poItems.find(p=>p.ID===item.poItemId);
    if(!poi) return null;
    const lineVal = item.invoicedQty * item.unitPrice; grossAmount += lineVal;
    const priceVariance = (item.unitPrice-poi.unitPrice)*item.invoicedQty;
    const qtyVariance = item.invoicedQty-(poi.grQuantity||0);
    let matchStatus='MATCHED';
    if(Math.abs(priceVariance)>0.01){matchStatus='PRICE_VARIANCE';hasVariance=true;}
    if(Math.abs(qtyVariance)>0&&matchStatus==='MATCHED'){matchStatus='QTY_VARIANCE';hasVariance=true;}
    const ii = { ID:uid(), invoice_ID:invId, lineItem:(idx+1)*10, poItem_ID:poi.ID,
                 book_ID:poi.book_ID, description:poi.description, condition:poi.condition,
                 invoicedQty:item.invoicedQty, grQty:poi.grQuantity||0,
                 unitPrice:item.unitPrice, poUnitPrice:poi.unitPrice,
                 totalValue:lineVal, priceVariance, matchStatus };
    DB.invoiceItems.push(ii); return ii;
  }).filter(Boolean);
  const inv = { ID:invId, invoiceNumber:invNum, invoiceDate:invoiceDate||today(),
                postingDate:today(), po_ID:poId, student_ID:po.student_ID, gr_ID:grId,
                vendorInvoiceNo, netAmount:grossAmount, taxAmount:0, grossAmount,
                status:hasVariance?'BLOCKED':'PENDING',
                paymentDueDate:addDays(2),
                matchStatus:hasVariance?'VARIANCE':'MATCHED',
                varianceAmount:invItems.reduce((s,i)=>s+Math.abs(i.priceVariance||0),0),
                paymentMode:paymentMode||'UPI',
                accountingDoc:`BACC${invNum.replace('BINV','')}`,
                remarks, createdAt:new Date().toISOString() };
  DB.invoices.push(inv);
  po.invoicePosted=true; po.status='INVOICE_POSTED';
  audit('BINV',invNum,'POSTED','Admin',`Invoice posted. Match:${inv.matchStatus}. ₹${grossAmount.toFixed(2)}`);
  return {...inv, items:invItems};
}

function approvePayment(invId, paymentMode) {
  const inv = DB.invoices.find(i=>i.ID===invId);
  if(!inv) throw new Error('Invoice not found');
  inv.status='PAID'; if(paymentMode) inv.paymentMode=paymentMode;
  const student = DB.students.find(s=>s.ID===inv.student_ID);
  if(student) student.totalEarned=(parseFloat(student.totalEarned)||0)+parseFloat(inv.grossAmount);
  audit('BINV',inv.invoiceNumber,'PAID','Admin',`Payment ₹${inv.grossAmount} via ${inv.paymentMode}`);
  return inv;
}

function getDashboardStats() {
  const totalSpend=DB.invoices.filter(i=>i.status==='PAID').reduce((s,i)=>s+parseFloat(i.grossAmount||0),0);
  const resaleVal=DB.resaleInventory.reduce((s,i)=>s+parseFloat(i.resalePrice||0)*parseInt(i.quantity||0),0);
  const purchVal=DB.resaleInventory.reduce((s,i)=>s+parseFloat(i.purchasePrice||0)*parseInt(i.quantity||0),0);
  return { totalPRs:DB.purchaseRequests.length, pendingPRs:DB.purchaseRequests.filter(p=>p.status==='PENDING').length,
           totalPOs:DB.purchaseOrders.length, totalGRs:DB.goodsReceipts.length,
           pendingPayments:DB.invoices.filter(i=>i.status==='PENDING').length,
           totalBooksIn:DB.goodsReceipts.length, totalSpend, totalResaleValue:resaleVal,
           grossProfit:resaleVal-purchVal, activeStudents:DB.students.filter(s=>s.status==='ACTIVE').length };
}

function getProfitReport() {
  return DB.resaleInventory.map(item => {
    const book = DB.books.find(b=>b.ID===item.book_ID);
    return { bookTitle:book?.title||'—', condition:item.condition, qty:item.quantity,
             buyPrice:item.purchasePrice, resalePrice:item.resalePrice,
             margin:item.resalePrice-item.purchasePrice,
             totalProfit:(item.resalePrice-item.purchasePrice)*item.quantity };
  });
}

function getDocumentFlow(poId) {
  const po=DB.purchaseOrders.find(p=>p.ID===poId); if(!po) return [];
  const flow=[];
  if(po.pr_ID){const pr=DB.purchaseRequests.find(p=>p.ID===po.pr_ID);if(pr)flow.push({step:'Book Purchase Request',documentNo:pr.prNumber,date:pr.prDate,status:pr.status,value:pr.totalValue,description:`By ${pr.requestedBy}`});}
  const student=DB.students.find(s=>s.ID===po.student_ID);
  flow.push({step:'Purchase Order',documentNo:po.poNumber,date:po.poDate,status:po.status,value:po.totalValue,description:`Student: ${student?.name}`});
  DB.goodsReceipts.filter(g=>g.po_ID===poId).forEach(gr=>flow.push({step:'Goods Receipt',documentNo:gr.grNumber,date:gr.grDate,status:gr.status,value:gr.totalValue,description:`mvt 101`}));
  DB.invoices.filter(i=>i.po_ID===poId).forEach(inv=>flow.push({step:'Student Payment',documentNo:inv.invoiceNumber,date:inv.invoiceDate,status:inv.status,value:inv.grossAmount,description:`${inv.matchStatus} via ${inv.paymentMode}`}));
  return flow;
}

// ── HTTP Server ───────────────────────────────────────────
function send(res,status,data){res.writeHead(status,{'Content-Type':'application/json','Access-Control-Allow-Origin':'*'});res.end(JSON.stringify(data));}
function ok(res,data){send(res,200,{value:data});}
function err(res,code,msg){send(res,code,{error:{message:msg}});}
async function body(req){return new Promise(r=>{let b='';req.on('data',c=>b+=c);req.on('end',()=>{try{r(JSON.parse(b||'{}'))}catch{r({})}});});}

const server = http.createServer(async(req,res)=>{
  const p=url.parse(req.url,true).pathname.replace(/\/$/,'');
  const method=req.method;
  if(method==='OPTIONS'){res.writeHead(204,{'Access-Control-Allow-Origin':'*','Access-Control-Allow-Methods':'GET,POST','Access-Control-Allow-Headers':'Content-Type'});return res.end();}
  if(p===''||p==='/'||p==='/index.html'){const hp=path.join(__dirname,'app/webapp/index.html');if(fs.existsSync(hp)){res.writeHead(200,{'Content-Type':'text/html'});return res.end(fs.readFileSync(hp));}return res.end('<h2>Server running. No index.html found.</h2>');}
  try {
    if(p==='/api/Students'&&method==='GET') return ok(res,DB.students);
    if(p==='/api/Books'&&method==='GET') return ok(res,DB.books);
    if(p==='/api/AuditLog'&&method==='GET') return ok(res,DB.auditLog.slice(0,50));
    if(p==='/api/PurchaseRequests'&&method==='GET') return ok(res,DB.purchaseRequests.map(pr=>({...pr,items:DB.prItems.filter(i=>i.pr_ID===pr.ID)})));
    if(p==='/api/PurchaseOrders'&&method==='GET') return ok(res,DB.purchaseOrders.map(po=>({...po,student:DB.students.find(s=>s.ID===po.student_ID),items:DB.poItems.filter(i=>i.po_ID===po.ID)})));
    if(p==='/api/GoodsReceipts'&&method==='GET') return ok(res,DB.goodsReceipts.map(gr=>({...gr,po:DB.purchaseOrders.find(p2=>p2.ID===gr.po_ID),student:DB.students.find(s=>s.ID===gr.student_ID)})));
    if(p==='/api/Invoices'&&method==='GET') return ok(res,DB.invoices.map(inv=>({...inv,po:DB.purchaseOrders.find(p2=>p2.ID===inv.po_ID),student:DB.students.find(s=>s.ID===inv.student_ID)})));
    if(p==='/api/ResaleInventory'&&method==='GET') return ok(res,DB.resaleInventory.map(i=>({...i,book:DB.books.find(b=>b.ID===i.book_ID)})));
    if(p==='/api/getDashboardStats()'&&method==='GET') return ok(res,getDashboardStats());
    if(p==='/api/getProfitReport()'&&method==='GET') return ok(res,getProfitReport());
    if(p.match(/^\/api\/PurchaseRequests\((.+)\)$/)&&method==='GET'){const id=p.match(/\((.+)\)/)[1];const pr=DB.purchaseRequests.find(r=>r.ID===id);if(!pr)return err(res,404,'Not found');return ok(res,{...pr,items:DB.prItems.filter(i=>i.pr_ID===id)});}
    if(p.match(/^\/api\/PurchaseOrders\((.+)\)$/)&&method==='GET'){const id=p.match(/\((.+)\)/)[1];const po=DB.purchaseOrders.find(r=>r.ID===id);if(!po)return err(res,404,'Not found');return ok(res,{...po,student:DB.students.find(s=>s.ID===po.student_ID),items:DB.poItems.filter(i=>i.po_ID===id)});}
    if(p.startsWith('/api/GoodsReceipts')&&method==='GET'){const qs=url.parse(req.url,true).query;const filter=qs['$filter'];if(filter){const m=filter.match(/po_ID eq (.+)/);if(m){const grs=DB.goodsReceipts.filter(g=>g.po_ID===m[1]);return ok(res,grs);}}return ok(res,DB.goodsReceipts);}
    if(method==='POST'){
      const b2=await body(req);
      if(p==='/api/createPR') return ok(res,createPR(b2));
      if(p==='/api/createPO') return ok(res,createPO(b2));
      if(p==='/api/postGR') return ok(res,postGR(b2));
      if(p==='/api/postInvoice') return ok(res,postInvoice(b2));
      const approveM=p.match(/^\/api\/PurchaseRequests\((.+)\)\/BookResaleService\.approvePR$/);
      if(approveM) return ok(res,approvePR(approveM[1],b2));
      const rejectM=p.match(/^\/api\/PurchaseRequests\((.+)\)\/BookResaleService\.rejectPR$/);
      if(rejectM) return ok(res,rejectPR(rejectM[1],b2));
      const payM=p.match(/^\/api\/Invoices\((.+)\)\/BookResaleService\.approvePayment$/);
      if(payM) return ok(res,approvePayment(payM[1],b2.paymentMode));
    }
    err(res,404,`Not found: ${method} ${p}`);
  } catch(e){ console.error('[ERR]',e.message); err(res,400,e.message); }
});

seed();
server.listen(PORT,()=>{
  console.log(`\n╔══════════════════════════════════════════════════════════╗`);
  console.log(`║  📚 Campus Book Resale System                            ║`);
  console.log(`║  Server: http://localhost:${PORT}                             ║`);
  console.log(`║  Open browser → http://localhost:${PORT}                      ║`);
  console.log(`╚══════════════════════════════════════════════════════════╝\n`);
});
module.exports = { DB, createPR, approvePR, rejectPR, createPO, postGR, postInvoice, approvePayment, getDashboardStats, getProfitReport, calcPrice };
