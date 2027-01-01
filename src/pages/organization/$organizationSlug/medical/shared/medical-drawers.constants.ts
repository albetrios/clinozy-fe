import { I18N_NAMESPACES } from '@/lib/i18n/namespaces.ts';

/** The Medical drawers' copy lives in the room's namespace: only this room opens them. */
export const MEDICAL_DRAWERS_NS = I18N_NAMESPACES.medical;

/**
 * Key paths for the Medical record drawers (`medical.md` › Forms, Popups,
 * Copy; verbatim): what every drawer shares — the records a "not found" toast
 * names, the partner pickers, the quick records, the delete confirm — then
 * each drawer's own words.
 */
export const MEDICAL_DRAWER_KEYS = {
  /** "<Record> not found · it may have been deleted" (`S:115`). */
  records: {
    medicine: 'drawers.records.medicine',
    supplier: 'drawers.records.supplier',
    manufacturer: 'drawers.records.manufacturer',
    mr: 'drawers.records.mr',
    sale: 'drawers.records.sale',
    purchaseOrder: 'drawers.records.purchaseOrder',
  },
  /** An edit drawer's primary (`medical.md:185, 203, 219, 234`). */
  saveChanges: 'drawers.saveChanges',
  /** "Add a name" — each record's one required field. */
  addName: 'drawers.addName',
  /** The partner pickers' searches, rows, groups and create actions. */
  pickers: {
    searchManufacturer: 'drawers.pickers.searchManufacturer',
    searchManufacturers: 'drawers.pickers.searchManufacturers',
    searchSupplier: 'drawers.pickers.searchSupplier',
    searchSuppliers: 'drawers.pickers.searchSuppliers',
    searchMrs: 'drawers.pickers.searchMrs',
    /** "2 medicines" — a manufacturer option's sub line (plural). */
    medicineCount: 'drawers.pickers.medicineCount',
    /** A partner option without a phone. */
    noPhone: 'drawers.pickers.noPhone',
    /** "Distributes ALVI" — the supplier picker's first group. */
    distributes: 'drawers.pickers.distributes',
    otherSuppliers: 'drawers.pickers.otherSuppliers',
    addManufacturer: 'drawers.pickers.addManufacturer',
    newManufacturer: 'drawers.pickers.newManufacturer',
    addSupplier: 'drawers.pickers.addSupplier',
    newSupplier: 'drawers.pickers.newSupplier',
    addMr: 'drawers.pickers.addMr',
    newMr: 'drawers.pickers.newMr',
  },
  /** The quick records' toasts (`medical.md:315–318`). */
  quick: {
    manufacturer: 'drawers.quick.manufacturer',
    supplier: 'drawers.quick.supplier',
    mr: 'drawers.quick.mr',
  },
  /** The reason confirm (`medical.md:366`): titles and the "deleted" toast. */
  deleteConfirm: {
    medicine: 'drawers.deleteConfirm.medicine',
    supplier: 'drawers.deleteConfirm.supplier',
    manufacturer: 'drawers.deleteConfirm.manufacturer',
    mr: 'drawers.deleteConfirm.mr',
    /** "Glycolac Cream deleted". */
    deleted: 'drawers.deleteConfirm.deleted',
  },
  /** New / Edit manufacturer (`medical.md:208–222`). */
  manufacturer: {
    title: {
      create: 'drawers.manufacturer.title.create',
      edit: 'drawers.manufacturer.title.edit',
    },
    sub: 'drawers.manufacturer.sub',
    steps: {
      maker: 'drawers.manufacturer.steps.maker',
      connections: 'drawers.manufacturer.steps.connections',
    },
    fields: {
      name: 'drawers.manufacturer.fields.name',
      colour: 'drawers.manufacturer.fields.colour',
      suppliers: 'drawers.manufacturer.fields.suppliers',
      suppliersHint: 'drawers.manufacturer.fields.suppliersHint',
      mrs: 'drawers.manufacturer.fields.mrs',
      mrsHint: 'drawers.manufacturer.fields.mrsHint',
      medicines: 'drawers.manufacturer.fields.medicines',
      /** "1 medicine in Stock" (plural). */
      medicineCount: 'drawers.manufacturer.fields.medicineCount',
      noMedicines: 'drawers.manufacturer.fields.noMedicines',
    },
    /** The footer's "· 2 suppliers · 1 MR" (each plural). */
    summary: {
      suppliers: 'drawers.manufacturer.summary.suppliers',
      mrs: 'drawers.manufacturer.summary.mrs',
    },
    save: 'drawers.manufacturer.save',
    saved: 'drawers.manufacturer.saved',
  },
  /** New / Edit supplier (`medical.md:190–206`). */
  supplier: {
    title: {
      create: 'drawers.supplier.title.create',
      edit: 'drawers.supplier.title.edit',
    },
    sub: 'drawers.supplier.sub',
    steps: {
      supplier: 'drawers.supplier.steps.supplier',
      distributes: 'drawers.supplier.steps.distributes',
      account: 'drawers.supplier.steps.account',
    },
    fields: {
      name: 'drawers.supplier.fields.name',
      phone: 'drawers.supplier.fields.phone',
      phoneHint: 'drawers.supplier.fields.phoneHint',
      gst: 'drawers.supplier.fields.gst',
      email: 'drawers.supplier.fields.email',
      emailPlaceholder: 'drawers.supplier.fields.emailPlaceholder',
      /** "Enter a valid email" — clinozy-be's 400 on `email`. */
      emailInvalid: 'drawers.supplier.fields.emailInvalid',
      address: 'drawers.supplier.fields.address',
      manufacturers: 'drawers.supplier.fields.manufacturers',
      manufacturersHint: 'drawers.supplier.fields.manufacturersHint',
      payable: 'drawers.supplier.fields.payable',
      /** "₹827 · 5 days" (plural on the days). */
      payableValue: 'drawers.supplier.fields.payableValue',
      nothingDue: 'drawers.supplier.fields.nothingDue',
      orders: 'drawers.supplier.fields.orders',
      /** "1 order · ₹4,236" (plural). */
      ordersValue: 'drawers.supplier.fields.ordersValue',
      noOrders: 'drawers.supplier.fields.noOrders',
    },
    /** The Account rows (`medical.md:200`). */
    account: {
      label: 'drawers.supplier.account.label',
      reference: 'drawers.supplier.account.reference',
      date: 'drawers.supplier.account.date',
      stage: 'drawers.supplier.account.stage',
      amount: 'drawers.supplier.account.amount',
      balance: 'drawers.supplier.account.balance',
      notBilled: 'drawers.supplier.account.notBilled',
      due: 'drawers.supplier.account.due',
      paid: 'drawers.supplier.account.paid',
      credit: 'drawers.supplier.account.credit',
      creditStage: 'drawers.supplier.account.creditStage',
      adjusted: 'drawers.supplier.account.adjusted',
      /** A credit nothing has been set against yet. */
      open: 'drawers.supplier.account.open',
      /** "₹50 left" — a part-used credit, what is still to set against orders. */
      left: 'drawers.supplier.account.left',
    },
    quickFill: {
      newOrder: 'drawers.supplier.quickFill.newOrder',
      /** "Pay ₹827" (Q-M1). */
      pay: 'drawers.supplier.quickFill.pay',
    },
    save: 'drawers.supplier.save',
    saved: 'drawers.supplier.saved',
  },
  /** New / Edit MR (`medical.md:224–237`). */
  mr: {
    title: { create: 'drawers.mr.title.create', edit: 'drawers.mr.title.edit' },
    sub: 'drawers.mr.sub',
    steps: { mr: 'drawers.mr.steps.mr', represents: 'drawers.mr.steps.represents' },
    fields: {
      name: 'drawers.mr.fields.name',
      phone: 'drawers.mr.fields.phone',
      phoneHint: 'drawers.mr.fields.phoneHint',
      nextVisit: 'drawers.mr.fields.nextVisit',
      manufacturers: 'drawers.mr.fields.manufacturers',
      manufacturersHint: 'drawers.mr.fields.manufacturersHint',
    },
    save: 'drawers.mr.save',
    saved: 'drawers.mr.saved',
  },
  /** Log MR visit (`medical.md:239–252`). */
  visit: {
    title: 'drawers.visit.title',
    steps: {
      visit: 'drawers.visit.steps.visit',
      details: 'drawers.visit.steps.details',
      notes: 'drawers.visit.steps.notes',
    },
    fields: {
      date: 'drawers.visit.fields.date',
      nextVisit: 'drawers.visit.fields.nextVisit',
      twoWeeks: 'drawers.visit.fields.twoWeeks',
      oneMonth: 'drawers.visit.fields.oneMonth',
      samples: 'drawers.visit.fields.samples',
      samplesPlaceholder: 'drawers.visit.fields.samplesPlaceholder',
      note: 'drawers.visit.fields.note',
    },
    /** "Next visit 12 Oct". */
    summary: 'drawers.visit.summary',
    save: 'drawers.visit.save',
    /** "Visit logged · reminder set for 12 Oct". */
    saved: 'drawers.visit.saved',
    /** A visit logged with no next one set. */
    savedNoReminder: 'drawers.visit.savedNoReminder',
  },
  /** Cancel order and Void sale (`medical.md:366`): titles and toasts. */
  flowConfirm: {
    cancelOrder: 'drawers.flowConfirm.cancelOrder',
    voidSale: 'drawers.flowConfirm.voidSale',
    /** "PO #430 cancelled". */
    cancelled: 'drawers.flowConfirm.cancelled',
    /** "Sale #978 voided". */
    voided: 'drawers.flowConfirm.voided',
  },
  /** New / Edit purchase order (`medical.md:254–267`). */
  purchaseOrder: {
    title: {
      create: 'drawers.purchaseOrder.title.create',
      edit: 'drawers.purchaseOrder.title.edit',
    },
    sub: 'drawers.purchaseOrder.sub',
    steps: {
      order: 'drawers.purchaseOrder.steps.order',
      items: 'drawers.purchaseOrder.steps.items',
    },
    fields: {
      supplier: 'drawers.purchaseOrder.fields.supplier',
      billNo: 'drawers.purchaseOrder.fields.billNo',
      date: 'drawers.purchaseOrder.fields.date',
      items: 'drawers.purchaseOrder.fields.items',
      medicine: 'drawers.purchaseOrder.fields.medicine',
      selectMedicine: 'drawers.purchaseOrder.fields.selectMedicine',
      searchMedicine: 'drawers.purchaseOrder.fields.searchMedicine',
      qty: 'drawers.purchaseOrder.fields.qty',
      free: 'drawers.purchaseOrder.fields.free',
      rate: 'drawers.purchaseOrder.fields.rate',
      amount: 'drawers.purchaseOrder.fields.amount',
      add: 'drawers.purchaseOrder.fields.add',
      total: 'drawers.purchaseOrder.fields.total',
      /** The MRP printed on the packs ordered (D8). */
      mrp: 'drawers.purchaseOrder.fields.mrp',
      /** The order's note ("30 DAYS DUE", D10). */
      note: 'drawers.purchaseOrder.fields.note',
      notePlaceholder: 'drawers.purchaseOrder.fields.notePlaceholder',
      /** "From K R Medical Agency" — the medicine picker's first group. */
      fromSupplier: 'drawers.purchaseOrder.fields.fromSupplier',
      otherMedicines: 'drawers.purchaseOrder.fields.otherMedicines',
      /** "8 in stock · ALVI". */
      inStock: 'drawers.purchaseOrder.fields.inStock',
      /** A loose-selling medicine's: "6 packs + 4 in stock · ALVI". */
      inStockLoose: 'drawers.purchaseOrder.fields.inStockLoose',
      /** "Out of stock · DERM". */
      outOfStock: 'drawers.purchaseOrder.fields.outOfStock',
      addMedicine: 'drawers.purchaseOrder.fields.addMedicine',
      newMedicine: 'drawers.purchaseOrder.fields.newMedicine',
      /** The red rate cell's tooltip. */
      enterRate: 'drawers.purchaseOrder.fields.enterRate',
      addLine: 'drawers.purchaseOrder.fields.addLine',
      tooManyLines: 'drawers.purchaseOrder.fields.tooManyLines',
      /** "Up to 9999 packs of a medicine, free ones included". */
      tooManyPacks: 'drawers.purchaseOrder.fields.tooManyPacks',
      /** "2 medicines · ₹4,236" — the Items step's peek (plural). */
      peek: 'drawers.purchaseOrder.fields.peek',
      /** The quick line's placeholder and its hint (`medical.md:261`). */
      quickLine: 'drawers.purchaseOrder.fields.quickLine',
      quickHint: 'drawers.purchaseOrder.fields.quickHint',
      /** "Arganlif Hair Serum 50 ml · 2 left" — a Low stock chip. */
      lowStockChip: 'drawers.purchaseOrder.fields.lowStockChip',
      /** Browse's inline field for a medicine the list lacks (`medical.md:413`). */
      newMedicineName: 'drawers.purchaseOrder.fields.newMedicineName',
      /** The line's GST column, and a rate in its picker ("12%"). */
      gst: 'drawers.purchaseOrder.fields.gst',
      gstRate: 'drawers.purchaseOrder.fields.gstRate',
      /** The order's one switch: on "Rates include GST", off "GST on top". */
      ratesIncludeGst: 'drawers.purchaseOrder.fields.ratesIncludeGst',
      gstOnTop: 'drawers.purchaseOrder.fields.gstOnTop',
      /** "Taxable ₹3,782.14 · GST ₹453.86". */
      gstTotals: 'drawers.purchaseOrder.fields.gstTotals',
    },
    quickFill: { reorder: 'drawers.purchaseOrder.quickFill.reorder' },
    /** "Enter the rate for Epriva Tab". */
    rateFor: 'drawers.purchaseOrder.rateFor',
    /** "Vitamin D3: up to 9999 packs, free ones included". */
    tooManyPacksFor: 'drawers.purchaseOrder.tooManyPacksFor',
    /** "Enter the rate for 2 medicines" (plural). */
    rateForCount: 'drawers.purchaseOrder.rateForCount',
    pickSupplier: 'drawers.purchaseOrder.pickSupplier',
    save: 'drawers.purchaseOrder.save',
    saved: 'drawers.purchaseOrder.saved',
    cancelOrder: 'drawers.purchaseOrder.cancelOrder',
  },
  /** Receive goods (`medical.md:269–279`). */
  receive: {
    title: 'drawers.receive.title',
    /** "K R Medical Agency · tick each item and enter batch & expiry". */
    sub: 'drawers.receive.sub',
    section: 'drawers.receive.section',
    arrived: 'drawers.receive.arrived',
    /** A line's toggle, spoken: "Arrived" / "Not arrived". */
    notArrived: 'drawers.receive.notArrived',
    medicine: 'drawers.receive.medicine',
    qty: 'drawers.receive.qty',
    /** A count above what was ordered — the extra is an unexpected item (feat-short-delivery). */
    overOrdered: 'drawers.receive.overOrdered',
    /** Under an ordered line: "Ordered 10" / "Ordered 10 + 2 free" — what the counts start at. */
    ordered: 'drawers.receive.ordered',
    orderedWithFree: 'drawers.receive.orderedWithFree',
    free: 'drawers.receive.free',
    batch: 'drawers.receive.batch',
    expiry: 'drawers.receive.expiry',
    expiryPlaceholder: 'drawers.receive.expiryPlaceholder',
    enterExpiry: 'drawers.receive.enterExpiry',
    tickArrived: 'drawers.receive.tickArrived',
    /** Ticked, with no pack and no free pack on any line. */
    enterCame: 'drawers.receive.enterCame',
    /** The table's footer button, after its plus sign (H:5388). */
    addUnexpected: 'drawers.receive.addUnexpected',
    /** An unexpected line's count left at 0. */
    enterQuantity: 'drawers.receive.enterQuantity',
    /** Each line's MRP, stored on the batch it fills (D8). */
    mrp: 'drawers.receive.mrp',
    /** The order's note, written as the goods arrive (D10). */
    note: 'drawers.receive.note',
    save: 'drawers.receive.save',
    saved: 'drawers.receive.saved',
  },
  /** Purchase order (view) (`medical.md:333–334`; H:5418–5421). */
  /** Purchases › GST summary (feat-purchase-line-gst). */
  gstSummary: {
    title: 'drawers.gstSummary.title',
    month: 'drawers.gstSummary.month',
    /** "Received orders · 3 orders · 14 lines". */
    summary: 'drawers.gstSummary.summary',
    byRate: 'drawers.gstSummary.byRate',
    byHsn: 'drawers.gstSummary.byHsn',
    rate: 'drawers.gstSummary.rate',
    hsn: 'drawers.gstSummary.hsn',
    /** A medicine without an HSN code. */
    noHsn: 'drawers.gstSummary.noHsn',
    lines: 'drawers.gstSummary.lines',
    taxable: 'drawers.gstSummary.taxable',
    gst: 'drawers.gstSummary.gst',
    total: 'drawers.gstSummary.total',
    totals: 'drawers.gstSummary.totals',
    empty: 'drawers.gstSummary.empty',
    download: 'drawers.gstSummary.download',
    downloaded: 'drawers.gstSummary.downloaded',
  },
  orderView: {
    /** A line that came short: "Short · 8 of 10" (feat-short-delivery D4). */
    short: 'drawers.orderView.short',
    /** "Lines that came short: 2". */
    shortCount: 'drawers.orderView.shortCount',
    /** A received order's line that never came — at ₹0, off the bill (bug 212). */
    notArrived: 'drawers.orderView.notArrived',
    /** Free packs that came short: "free 0 of 2" (bug 212). */
    freeShort: 'drawers.orderView.freeShort',
    /** A line's GST when its rate excludes it: "12% extra". */
    gstOnTopRate: 'drawers.orderView.gstOnTopRate',
    title: 'drawers.orderView.title',
    /** "Shree Ramdev Medical Agency · received, stock added · items locked". */
    subReceived: 'drawers.orderView.subReceived',
    /** "Akshar Medicines · paid, locked". */
    subPaid: 'drawers.orderView.subPaid',
    /** "Payable ₹2,980". */
    payable: 'drawers.orderView.payable',
    /** "Paid ₹1,296". */
    paid: 'drawers.orderView.paid',
    /** "Paid ₹1,200 of ₹1,296". */
    paidOf: 'drawers.orderView.paidOf',
    /** "Paid ₹9,120 + ₹1,410 in supplier credits" — a paid order its credits helped settle. */
    paidWithCredits: 'drawers.orderView.paidWithCredits',
    /** "Pay ₹2,980" (Q-M1). */
    pay: 'drawers.orderView.pay',
    /** A paid order's primary: its A4 purchase order (`medical.md:339`, Q-M7). */
    print: 'drawers.orderView.print',
    /** The order's note — the one field a received order still changes (D10). */
    note: 'drawers.orderView.note',
    saveNote: 'drawers.orderView.saveNote',
    noteSaved: 'drawers.orderView.noteSaved',
  },
  /** Sale (view) (`medical.md:333–338`; H:5422–5426). */
  sale: {
    title: 'drawers.sale.title',
    /** "Rhea Shah · Today 10:12 · a sale is changed by a return, not edited". */
    sub: 'drawers.sale.sub',
    /** A sale with no customer on record. */
    walkIn: 'drawers.sale.walkIn',
    badges: {
      paid: 'drawers.sale.badges.paid',
      unpaid: 'drawers.sale.badges.unpaid',
      /** "Returned ₹239". */
      returned: 'drawers.sale.badges.returned',
      /** "Invoice #785 · in patient file". */
      invoice: 'drawers.sale.badges.invoice',
    },
    medicines: 'drawers.sale.medicines',
    medicine: 'drawers.sale.medicine',
    batch: 'drawers.sale.batch',
    qty: 'drawers.sale.qty',
    amount: 'drawers.sale.amount',
    /** "2 medicines · ₹1,200" (plural). */
    summary: 'drawers.sale.summary',
    /** "Collect ₹563". */
    collect: 'drawers.sale.collect',
    returnMedicines: 'drawers.sale.returnMedicines',
    voidSale: 'drawers.sale.voidSale',
    /** "₹563 received". */
    collected: 'drawers.sale.collected',
  },
  /** Return from patient (`medical.md:283–295`). */
  saleReturn: {
    title: 'drawers.saleReturn.title',
    /** "Rhea Shah · returned packs go back into their batch; damaged or reaction packs are written off". */
    sub: 'drawers.saleReturn.sub',
    steps: {
      back: 'drawers.saleReturn.steps.back',
      reason: 'drawers.saleReturn.steps.reason',
    },
    medicine: 'drawers.saleReturn.medicine',
    batch: 'drawers.saleReturn.batch',
    sold: 'drawers.saleReturn.sold',
    refund: 'drawers.saleReturn.refund',
    return: 'drawers.saleReturn.return',
    reason: 'drawers.saleReturn.reason',
    reasons: {
      unused: 'drawers.saleReturn.reasons.unused',
      reaction: 'drawers.saleReturn.reasons.reaction',
      rx_changed: 'drawers.saleReturn.reasons.rx_changed',
      wrong_item: 'drawers.saleReturn.reasons.wrong_item',
      damaged: 'drawers.saleReturn.reasons.damaged',
    },
    refundBy: 'drawers.saleReturn.refundBy',
    /** "Refund by" · "Store credit": the money stays as the customer's credit (MD33). */
    storeCredit: 'drawers.saleReturn.storeCredit',
    quickFill: 'drawers.saleReturn.quickFill',
    /** "Refund ₹550". */
    save: 'drawers.saleReturn.save',
    /** "Keep ₹550 as store credit". */
    saveCredit: 'drawers.saleReturn.saveCredit',
    /** "Unused · ₹550". */
    summary: 'drawers.saleReturn.summary',
    nothing: 'drawers.saleReturn.nothing',
    /** "₹550 refunded · stock added back". */
    refunded: 'drawers.saleReturn.refunded',
    /** "₹550 refunded · stock written off" (Damaged, Reaction). */
    refundedWrittenOff: 'drawers.saleReturn.refundedWrittenOff',
    /** "₹550 kept as store credit · stock added back". */
    credited: 'drawers.saleReturn.credited',
    creditedWrittenOff: 'drawers.saleReturn.creditedWrittenOff',
    /** Only free packs come back (bug 65): in place of the refund choice and the amount. */
    nothingToRefund: 'drawers.saleReturn.nothingToRefund',
    /** "Take back · nothing to refund". */
    saveFree: 'drawers.saleReturn.saveFree',
    /** "Stock added back · nothing to refund". */
    returnedFree: 'drawers.saleReturn.returnedFree',
    returnedFreeWrittenOff: 'drawers.saleReturn.returnedFreeWrittenOff',
    /** A sale still owing takes no return (`409 sale_not_paid`, MD24): collect first. */
    notPaid: 'drawers.saleReturn.notPaid',
  },
  /** "Is this right?" — an expiry month already past, before Receive goods or a medicine saves (bug 87). */
  pastExpiry: {
    title: 'drawers.pastExpiry.title',
    body: 'drawers.pastExpiry.body',
    /** "Epriva Tab · expires 06/20". */
    line: 'drawers.pastExpiry.line',
    confirm: 'drawers.pastExpiry.confirm',
    change: 'drawers.pastExpiry.change',
  },
  /** Return expiring stock (`medical.md:297–309`). */
  expiring: {
    title: 'drawers.expiring.title',
    /** "Glycolac Cream · batch 026-312 · expires 11/26". */
    sub: 'drawers.expiring.sub',
    supplier: 'drawers.expiring.supplier',
    /** "Bought at ₹123". */
    boughtAt: 'drawers.expiring.boughtAt',
    quantity: 'drawers.expiring.quantity',
    /** A loose-selling medicine's: "Quantity (units)" (D5). */
    quantityUnits: 'drawers.expiring.quantityUnits',
    /** "of 3". */
    of: 'drawers.expiring.of',
    creditNote: 'drawers.expiring.creditNote',
    /** Asked when neither the batch nor the supplier has a price: "Price of one pack, with GST". */
    packPrice: 'drawers.expiring.packPrice',
    enterPackPrice: 'drawers.expiring.enterPackPrice',
    badges: {
      /** "Credit ₹369". */
      credit: 'drawers.expiring.badges.credit',
      /** "58 days left" (plural). */
      daysLeft: 'drawers.expiring.badges.daysLeft',
    },
    /** "Credit reduces what you owe Akshar Medicines". */
    summary: 'drawers.expiring.summary',
    save: 'drawers.expiring.save',
    /** "3 returned · ₹369 credit from Akshar Medicines". */
    saved: 'drawers.expiring.saved',
  },
  /** Prescriptions to fill (`medical.md:417–431`). */
  prescriptions: {
    /** "Rx #500 · 17 Sep 2026 · Flubolt 400, Clonix-B Lotion". */
    sub: 'drawers.prescriptions.sub',
    /** The list's search, counting every one waiting: "23 waiting · search name, mobile or Rx". */
    search: 'drawers.prescriptions.search',
  },
  /**
   * "Send payment reminders" (`medical.md:17`; Q-M6 — the prototype toasts
   * "WhatsApp reminders sent for unpaid sales", H:5441): who owes the store,
   * each reached from here; nothing is sent by the app.
   */
  reminders: {
    title: 'drawers.reminders.title',
    /** "3 customers owe ₹1,742". */
    summary: 'drawers.reminders.summary',
    /** What the buttons do — open WhatsApp or the phone; the user sends. */
    hint: 'drawers.reminders.hint',
    /** "Showing the 100 who owe most — …": the list stops at its limit while more owe (bug 211). */
    topShown: 'drawers.reminders.topShown',
    /** "₹563 due · Sale #983". */
    dueOne: 'drawers.reminders.dueOne',
    /** "₹1,226 due · 2 sales". */
    dueMany: 'drawers.reminders.dueMany',
    noPhone: 'drawers.reminders.noPhone',
    whatsApp: 'drawers.reminders.whatsApp',
    call: 'drawers.reminders.call',
    copy: 'drawers.reminders.copy',
    copied: 'drawers.reminders.copied',
    /** What the customer reads — rendered in the message language (Q-X2). */
    message: 'drawers.reminders.message',
  },
  /** New / Edit medicine (`medical.md:170–188`). */
  medicine: {
    title: {
      create: 'drawers.medicine.title.create',
      edit: 'drawers.medicine.title.edit',
    },
    /** "ALVI · Adapalene 0.1% + Clindamycin". */
    sub: 'drawers.medicine.sub',
    /** "ALVI · composition not set". */
    subNoComposition: 'drawers.medicine.subNoComposition',
    steps: {
      main: 'drawers.medicine.steps.main',
      batches: 'drawers.medicine.steps.batches',
    },
    /** The 11px section labels inside the steps (H:3836). */
    groups: {
      medicine: 'drawers.medicine.groups.medicine',
      price: 'drawers.medicine.groups.price',
    },
    fields: {
      name: 'drawers.medicine.fields.name',
      manufacturer: 'drawers.medicine.fields.manufacturer',
      composition: 'drawers.medicine.fields.composition',
      compositionHint: 'drawers.medicine.fields.compositionHint',
      compositionPlaceholder: 'drawers.medicine.fields.compositionPlaceholder',
      soldWith: 'drawers.medicine.fields.soldWith',
      prescriptionOnly: 'drawers.medicine.fields.prescriptionOnly',
      overTheCounter: 'drawers.medicine.fields.overTheCounter',
      /** The GST HSN code (change-pharmacy-record-fields D9). */
      hsnCode: 'drawers.medicine.fields.hsnCode',
      hsnCodeHint: 'drawers.medicine.fields.hsnCodeHint',
      /** "Enter the HSN code as 4, 6 or 8 digits" — clinozy-be's 400 on `hsn_code`. */
      hsnCodeInvalid: 'drawers.medicine.fields.hsnCodeInvalid',
      /** The pack as printed ("1*10"). */
      pack: 'drawers.medicine.fields.pack',
      packHint: 'drawers.medicine.fields.packHint',
      packPlaceholder: 'drawers.medicine.fields.packPlaceholder',
      /** Loose units in a pack (D1, D5). */
      unitsPerPack: 'drawers.medicine.fields.unitsPerPack',
      unitsPerPackHint: 'drawers.medicine.fields.unitsPerPackHint',
      /** "Sell or return its stock first" — locked while it holds stock (D7). */
      unitsPerPackLocked: 'drawers.medicine.fields.unitsPerPackLocked',
      decreaseUnits: 'drawers.medicine.fields.decreaseUnits',
      increaseUnits: 'drawers.medicine.fields.increaseUnits',
    },
    /** The price panel (H:2916). */
    price: {
      mrp: 'drawers.medicine.price.mrp',
      inclGst: 'drawers.medicine.price.inclGst',
      gst: 'drawers.medicine.price.gst',
      beforeGst: 'drawers.medicine.price.beforeGst',
      /** "GST 18%". */
      gstAmount: 'drawers.medicine.price.gstAmount',
      bestBuyRate: 'drawers.medicine.price.bestBuyRate',
      addSupplierPrice: 'drawers.medicine.price.addSupplierPrice',
      margin: 'drawers.medicine.price.margin',
    },
    /** The stock levels panel (H:2917). */
    stock: {
      title: 'drawers.medicine.stock.title',
      /** "8 in stock · Healthy". */
      now: 'drawers.medicine.stock.now',
      states: {
        healthy: 'drawers.medicine.stock.states.healthy',
        reorder: 'drawers.medicine.stock.states.reorder',
        overstocked: 'drawers.medicine.stock.states.overstocked',
        out: 'drawers.medicine.stock.states.out',
      },
      reorderAt: 'drawers.medicine.stock.reorderAt',
      fillUpTo: 'drawers.medicine.stock.fillUpTo',
      decreaseReorder: 'drawers.medicine.stock.decreaseReorder',
      increaseReorder: 'drawers.medicine.stock.increaseReorder',
      decreaseFill: 'drawers.medicine.stock.decreaseFill',
      increaseFill: 'drawers.medicine.stock.increaseFill',
      /** "Reorder alert when stock falls to 2." */
      hintAlert: 'drawers.medicine.stock.hintAlert',
      /** "Order 10 to fill up to 10. Shows under Stock › Low stock." */
      hintOrder: 'drawers.medicine.stock.hintOrder',
      /** A loose-selling medicine's: "3 packs + 4 in stock · Healthy". */
      nowLoose: 'drawers.medicine.stock.nowLoose',
      reorderAtUnits: 'drawers.medicine.stock.reorderAtUnits',
      fillUpToUnits: 'drawers.medicine.stock.fillUpToUnits',
      /** "Reorder alert when stock falls to 20 units." (plural). */
      hintAlertUnits: 'drawers.medicine.stock.hintAlertUnits',
      /** "Order 3 packs to fill up to 30 units. Shows under Stock › Low stock." */
      hintOrderPacks: 'drawers.medicine.stock.hintOrderPacks',
      /** "Counted in units · 10 per pack". */
      unitsNote: 'drawers.medicine.stock.unitsNote',
    },
    batches: {
      title: 'drawers.medicine.batches.title',
      batch: 'drawers.medicine.batches.batch',
      expiry: 'drawers.medicine.batches.expiry',
      expiryPlaceholder: 'drawers.medicine.batches.expiryPlaceholder',
      qty: 'drawers.medicine.batches.qty',
      /** The Qty column of a loose-selling medicine: "Units". */
      qtyUnits: 'drawers.medicine.batches.qtyUnits',
      rate: 'drawers.medicine.batches.rate',
      /** The MRP printed on the batch, a pack's (D8). */
      mrp: 'drawers.medicine.batches.mrp',
      add: 'drawers.medicine.batches.add',
      /** "8 in stock" — the batches' total. */
      total: 'drawers.medicine.batches.total',
      /** "Enter the expiry as MM/YY". */
      expiryInvalid: 'drawers.medicine.batches.expiryInvalid',
      batchMissing: 'drawers.medicine.batches.batchMissing',
      /** "A batch holds up to 9999 packs". */
      tooMany: 'drawers.medicine.batches.tooMany',
    },
    rates: {
      title: 'drawers.medicine.rates.title',
      supplier: 'drawers.medicine.rates.supplier',
      rate: 'drawers.medicine.rates.rate',
      free: 'drawers.medicine.rates.free',
      leadDays: 'drawers.medicine.rates.leadDays',
      add: 'drawers.medicine.rates.add',
      /** The red rate cell's tooltip: "Enter this supplier’s rate". */
      rateMissing: 'drawers.medicine.rates.rateMissing',
    },
    badges: {
      /** "8 in stock". */
      inStock: 'drawers.medicine.badges.inStock',
      /** "Best ₹440 · K R Medical Agency". */
      best: 'drawers.medicine.badges.best',
    },
    save: 'drawers.medicine.save',
    toasts: {
      /** "Added Azelan 20% Cream". */
      added: 'drawers.medicine.toasts.added',
      /** "Saved Azelan 20% Cream". */
      saved: 'drawers.medicine.toasts.saved',
      enterMrp: 'drawers.medicine.toasts.enterMrp',
      enterRates: 'drawers.medicine.toasts.enterRates',
      /** "Pick a manufacturer" — when no maker is picked yet. */
      pickManufacturer: 'drawers.medicine.toasts.pickManufacturer',
    },
  },
} as const;

/** The drawers' root test ids; their parts derive theirs (`medicine-drawer-save` …). */
export const MEDICAL_DRAWER_TEST_IDS = {
  medicine: 'medicine-drawer',
  supplier: 'supplier-drawer',
  manufacturer: 'manufacturer-drawer',
  mr: 'rep-drawer',
  visit: 'rep-visit-drawer',
  purchaseOrder: 'purchase-order-drawer',
  receive: 'receive-goods-drawer',
  orderView: 'purchase-order-view-drawer',
  sale: 'sale-drawer',
  saleReturn: 'sale-return-drawer',
  expiring: 'expiring-return-drawer',
  prescriptions: 'prescriptions-to-fill',
  reminders: 'payment-reminders',
  gstSummary: 'purchase-gst-summary',
} as const;

/** A drawer stacked on another takes its kind's id with this suffix (`supplier-drawer-stacked`). */
export const MEDICAL_STACKED_SUFFIX = '-stacked';
