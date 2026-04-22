using campus.books as db from '../db/schema';

service BookResaleService @(path: '/api') {

  // ── Master Data ──────────────────────────────────────────
  entity Students          as projection on db.Students;
  entity Books             as projection on db.Books;
  entity PricingConditions as projection on db.PricingConditions;
  entity SourceList        as projection on db.SourceList;
  entity ResaleInventory   as projection on db.ResaleInventory;
  entity AuditLog          as projection on db.AuditLog;

  // ── Transactional ────────────────────────────────────────
  entity PurchaseRequests  as projection on db.PurchaseRequests
    actions {
      action approvePR(approvedBy: String, remarks: String) returns PurchaseRequests;
      action rejectPR(remarks: String)                      returns PurchaseRequests;
    };
  entity PRItems           as projection on db.PRItems;

  entity PurchaseOrders    as projection on db.PurchaseOrders;
  entity POItems           as projection on db.POItems;

  entity GoodsReceipts     as projection on db.GoodsReceipts;
  entity GRItems           as projection on db.GRItems;

  entity Invoices          as projection on db.Invoices
    actions {
      action approvePayment(paymentMode: String) returns Invoices;
    };
  entity InvoiceItems      as projection on db.InvoiceItems;

  // ── Unbound Actions ──────────────────────────────────────
  action createPR(
    requestedBy : String,
    purpose     : String,
    semester    : Integer,
    items       : array of {
      bookId         : UUID;
      description    : String;
      condition      : String;
      quantity       : Integer;
      estimatedPrice : Decimal;
    }
  ) returns db.PurchaseRequests;

  action createPO(
    prId           : UUID,
    studentId      : UUID,
    collectDate    : Date,
    collectionPoint: String,
    createdByName  : String,
    terms          : String,
    items          : array of {
      prItemId  : UUID;
      quantity  : Integer;
      unitPrice : Decimal;
      condition : String;
    }
  ) returns db.PurchaseOrders;

  action postGR(
    poId       : UUID,
    grDate     : Date,
    receivedBy : String,
    remarks    : String,
    items      : array of {
      poItemId      : UUID;
      receivedQty   : Integer;
      rejectedQty   : Integer;
      condition     : String;
      conditionNotes: String;
    }
  ) returns db.GoodsReceipts;

  action postInvoice(
    poId           : UUID,
    grId           : UUID,
    vendorInvoiceNo: String,
    invoiceDate    : Date,
    paymentMode    : String,
    items          : array of {
      poItemId    : UUID;
      invoicedQty : Integer;
      unitPrice   : Decimal;
    },
    remarks : String
  ) returns db.Invoices;

  // ── Info Record auto-price calculation ───────────────────
  function getInfoRecordPrice(bookId: UUID, condition: String) returns {
    buyPrice    : Decimal;
    resellPrice : Decimal;
    margin      : Decimal;
    marginPct   : Decimal;
    buyPercent  : Decimal;
    resellPercent: Decimal;
  };

  // ── Auto-source best student for a book ──────────────────
  function getAutoSource(bookId: UUID, condition: String) returns {
    studentId   : UUID;
    studentName : String;
    studentCode : String;
    priority    : Integer;
    condition   : String;
  };

  // ── Dashboard ────────────────────────────────────────────
  function getDashboardStats() returns {
    totalPRs        : Integer;
    pendingPRs      : Integer;
    totalPOs        : Integer;
    totalGRs        : Integer;
    pendingPayments : Integer;
    totalBooksIn    : Integer;
    totalSpend      : Decimal;
    totalResaleValue: Decimal;
    grossProfit     : Decimal;
    activeStudents  : Integer;
  };

  function getDocumentFlow(poId: UUID) returns array of {
    step        : String;
    documentNo  : String;
    date        : String;
    status      : String;
    value       : Decimal;
    description : String;
  };

  function getProfitReport() returns array of {
    bookTitle    : String;
    condition    : String;
    qty          : Integer;
    buyPrice     : Decimal;
    resalePrice  : Decimal;
    margin       : Decimal;
    totalProfit  : Decimal;
  };
}
