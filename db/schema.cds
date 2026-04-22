namespace campus.books;

using { cuid, managed } from '@sap/cds/common';

// ─────────────────────────────────────────────────────────────
//  MASTER DATA
// ─────────────────────────────────────────────────────────────

/** Students who sell books — mapped to SAP Vendor concept */
entity Students : cuid, managed {
  studentCode    : String(10)   @title: 'Student Code';
  name           : String(100)  @title: 'Full Name';
  rollNumber     : String(20)   @title: 'Roll Number';
  email          : String(100)  @title: 'Email';
  phone          : String(15)   @title: 'Phone';
  department     : String(100)  @title: 'Department';
  semester       : Integer      @title: 'Semester';
  totalSold      : Integer      @title: 'Books Sold' default 0;
  totalEarned    : Decimal(13,2)@title: 'Total Earned (₹)' default 0;
  rating         : Decimal(3,1) @title: 'Seller Rating' default 5.0;
  status         : String(10)   @title: 'Status' default 'ACTIVE';
  /** SAP equivalent: Vendor Master (XK01) */
}

/** Books available for resale — mapped to SAP Material */
entity Books : cuid, managed {
  isbn           : String(20)   @title: 'ISBN';
  title          : String(200)  @title: 'Book Title';
  author         : String(200)  @title: 'Author';
  subject        : String(100)  @title: 'Subject';
  semester       : Integer      @title: 'Target Semester';
  department     : String(100)  @title: 'Department';
  mrp            : Decimal(10,2)@title: 'MRP (₹)';
  currentStock   : Integer      @title: 'Current Stock' default 0;
  reservedStock  : Integer      @title: 'Reserved Stock' default 0;
  totalPurchased : Integer      @title: 'Total Purchased' default 0;
  totalResold    : Integer      @title: 'Total Resold' default 0;
  status         : String(10)   @title: 'Status' default 'ACTIVE';
  /** SAP equivalent: Material Master (MM01) */
}

/** Condition-based pricing — SAP Info Record (ME11) */
entity PricingConditions : cuid, managed {
  book           : Association to Books;
  condition      : String(15)   @title: 'Book Condition';
  /** NEW=80%, GOOD=60%, WORN=40% of MRP */
  buyPercent     : Decimal(5,2) @title: 'Buy % of MRP';
  resellPercent  : Decimal(5,2) @title: 'Resell % of MRP';
  buyPrice       : Decimal(10,2)@title: 'Buy Price (₹)';
  resellPrice    : Decimal(10,2)@title: 'Resell Price (₹)';
  margin         : Decimal(10,2)@title: 'Margin (₹)';
  marginPercent  : Decimal(5,2) @title: 'Margin %';
  validFrom      : Date         @title: 'Valid From';
  validTo        : Date         @title: 'Valid To';
  /** SAP equivalent: Purchasing Info Record (ME11) */
}

/** Source List — preferred students/sellers for each book (ME01) */
entity SourceList : cuid, managed {
  book           : Association to Books;
  student        : Association to Students;
  condition      : String(15)   @title: 'Condition Supplied';
  priority       : Integer      @title: 'Priority' default 1;
  validFrom      : Date;
  validTo        : Date;
  fixed          : Boolean      @title: 'Fixed Source' default false;
  /** SAP equivalent: Source List (ME01) */
}

// ─────────────────────────────────────────────────────────────
//  STEP 1 — PURCHASE REQUEST (ME51N)
// ─────────────────────────────────────────────────────────────
entity PurchaseRequests : cuid, managed {
  prNumber       : String(20)   @title: 'PR Number';
  prDate         : Date         @title: 'PR Date';
  requestedBy    : String(100)  @title: 'Requested By';
  purpose        : String(300)  @title: 'Purpose';
  semester       : Integer      @title: 'Semester';
  status         : String(20)   @title: 'Status' default 'PENDING';
  totalValue     : Decimal(13,2)@title: 'Total Value (₹)';
  approvedBy     : String(100)  @title: 'Approved By';
  approvedOn     : Date         @title: 'Approved On';
  remarks        : String(300)  @title: 'Remarks';
  items          : Composition of many PRItems on items.pr = $self;
}

entity PRItems : cuid {
  pr             : Association to PurchaseRequests;
  lineItem       : Integer;
  book           : Association to Books;
  description    : String(200);
  condition      : String(15)   @title: 'Required Condition';
  quantity       : Integer;
  estimatedPrice : Decimal(10,2);
  totalValue     : Decimal(13,2);
  status         : String(20)   default 'OPEN';
  poQuantity     : Integer      default 0;
}

// ─────────────────────────────────────────────────────────────
//  STEP 2 — PURCHASE ORDER (ME21N)
// ─────────────────────────────────────────────────────────────
entity PurchaseOrders : cuid, managed {
  poNumber       : String(20)   @title: 'PO Number';
  poDate         : Date;
  student        : Association to Students;
  /** SAP: Vendor on PO */
  collectDate    : Date         @title: 'Collection Date';
  collectionPoint: String(200)  @title: 'Collection Point';
  status         : String(20)   default 'OPEN';
  totalValue     : Decimal(13,2);
  currency       : String(5)    default 'INR';
  pr             : Association to PurchaseRequests;
  grPosted       : Boolean      default false;
  invoicePosted  : Boolean      default false;
  createdByName  : String(100);
  terms          : String(300);
  items          : Composition of many POItems on items.po = $self;
}

entity POItems : cuid {
  po             : Association to PurchaseOrders;
  lineItem       : Integer;
  book           : Association to Books;
  prItem         : Association to PRItems;
  description    : String(200);
  condition      : String(15);
  quantity       : Integer;
  unitPrice      : Decimal(10,2);
  totalValue     : Decimal(13,2);
  grQuantity     : Integer      default 0;
  openQuantity   : Integer;
  taxPercent     : Decimal(5,2) default 0;
  /** Books are GST exempt — tax = 0% */
}

// ─────────────────────────────────────────────────────────────
//  STEP 3 — GOODS RECEIPT (MIGO mvt 101)
// ─────────────────────────────────────────────────────────────
entity GoodsReceipts : cuid, managed {
  grNumber       : String(20)   @title: 'GR Number';
  grDate         : Date;
  po             : Association to PurchaseOrders;
  student        : Association to Students;
  receivedBy     : String(100);
  deliveryNote   : String(50);
  movementType   : String(10)   default '101';
  status         : String(20)   default 'POSTED';
  totalValue     : Decimal(13,2);
  remarks        : String(300);
  items          : Composition of many GRItems on items.gr = $self;
}

entity GRItems : cuid {
  gr             : Association to GoodsReceipts;
  lineItem       : Integer;
  poItem         : Association to POItems;
  book           : Association to Books;
  description    : String(200);
  condition      : String(15);
  receivedQty    : Integer;
  rejectedQty    : Integer      default 0;
  acceptedQty    : Integer;
  unitPrice      : Decimal(10,2);
  totalValue     : Decimal(13,2);
  conditionNotes : String(200);
}

// ─────────────────────────────────────────────────────────────
//  STEP 4 — INVOICE / STUDENT PAYMENT (MIRO)
// ─────────────────────────────────────────────────────────────
entity Invoices : cuid, managed {
  invoiceNumber  : String(20)   @title: 'Invoice Number';
  invoiceDate    : Date;
  postingDate    : Date;
  po             : Association to PurchaseOrders;
  student        : Association to Students;
  gr             : Association to GoodsReceipts;
  vendorInvoiceNo: String(50)   @title: 'Student Receipt No.';
  netAmount      : Decimal(13,2);
  taxAmount      : Decimal(13,2) default 0;
  grossAmount    : Decimal(13,2);
  status         : String(20)   default 'PENDING';
  paymentDueDate : Date;
  matchStatus    : String(20)   default 'PENDING';
  varianceAmount : Decimal(13,2) default 0;
  paymentMode    : String(30)   default 'UPI';
  accountingDoc  : String(20);
  remarks        : String(300);
  items          : Composition of many InvoiceItems on items.invoice = $self;
}

entity InvoiceItems : cuid {
  invoice        : Association to Invoices;
  lineItem       : Integer;
  poItem         : Association to POItems;
  book           : Association to Books;
  description    : String(200);
  condition      : String(15);
  invoicedQty    : Integer;
  grQty          : Integer;
  unitPrice      : Decimal(10,2);
  poUnitPrice    : Decimal(10,2);
  totalValue     : Decimal(13,2);
  priceVariance  : Decimal(10,2) default 0;
  matchStatus    : String(20)   default 'MATCHED';
}

// ─────────────────────────────────────────────────────────────
//  RESALE INVENTORY — books bought, priced for resale
// ─────────────────────────────────────────────────────────────
entity ResaleInventory : cuid, managed {
  book           : Association to Books;
  condition      : String(15);
  quantity       : Integer;
  purchasePrice  : Decimal(10,2);
  resalePrice    : Decimal(10,2);
  potentialMargin: Decimal(13,2);
  source         : Association to GoodsReceipts;
  status         : String(20)   default 'AVAILABLE';
}

// ─────────────────────────────────────────────────────────────
//  AUDIT LOG
// ─────────────────────────────────────────────────────────────
entity AuditLog : cuid, managed {
  documentType   : String(10);
  documentNo     : String(20);
  action         : String(50);
  performedBy    : String(100);
  description    : String(500);
  timestamp      : Timestamp;
}
