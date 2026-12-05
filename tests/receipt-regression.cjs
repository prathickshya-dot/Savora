/* eslint-disable @typescript-eslint/no-require-imports -- CommonJS regression harness loads transpiled TypeScript. */
const assert = require('node:assert/strict');
const ts = require('typescript');
const fs = require('node:fs');
const path = require('node:path');
const source = fs.readFileSync(path.join(__dirname,'../src/lib/autofresh.ts'),'utf8').replace(' "@/data/foodkeeper.json"', ' "../data/foodkeeper.json"');
const compiled = ts.transpileModule(source,{compilerOptions:{module:ts.ModuleKind.CommonJS,esModuleInterop:true,target:ts.ScriptTarget.ES2022}}).outputText;
const mod = {exports:{}};
new Function('require','module','exports',compiled)(specifier=>specifier === '../data/foodkeeper.json' ? require('../src/data/foodkeeper.json') : require(specifier),mod,mod.exports);
const {parseReceiptLines,parseIndianReceiptDate,parseReceiptTotal,findFoodKeeperMatch,createReminderSuggestion}=mod.exports;
const receipt = `NILGIRIS SRI DURGAI ENTERPRISES
NO.3A/2 GANDHI ROAD, ALAPAKKAM
CHENNAI - 63
GSTN: 33CNSPP5822N1Z9
Bill No : 38883
Counter : PS1 Date : 03/12/26
Item Name Qty MRP S.Price Amount
HELLO PANDA COCOA1.00 120.000120.00 120.00
CHUPA CHUPS 2.00 5.000 5.00 10.00
BIG BABOL 1.00 40.000 40.00 40.00
BOOMER BUBBLE GUM1.00 10.000 10.00 10.00
WINKIES MINI SWIS 1.00 10.000 10.00 10.00
WINKIES V MINI SW 1.00 10.000 10.00 10.00
SAFARI CARAMEL CR 1.00 10.000 10.00 10.00
BRIT MILK BISCUIT 1.00 20.000 20.00 20.00
SUNFEAST MARIE LI 1.00 20.000 20.00 20.00
AROKYA FULL CREAM 1.00 43.000 43.00 43.00
AA PIRANDAI 1.00 50.000 50.00 50.00
Tot Qty 12 Gross : 343.00
Tot Items 11
TOTAL : 343.00
Wallet : 343.00`;
const rows=parseReceiptLines(receipt);
console.log(rows.map(x=>[x.name,x.quantity,x.price,x.confidence]));
assert.equal(rows.length,11);
assert.equal(rows.reduce((n,x)=>n+x.quantity,0),12);
assert.equal(rows.reduce((n,x)=>n+x.price,0),343);
assert.equal(rows[0].name,'HELLO PANDA COCOA');
assert.equal(rows[0].unitPrice,120);
assert.equal(parseIndianReceiptDate(receipt),'2026-12-03');
assert.equal(parseReceiptTotal(receipt),343);
const generic=parseReceiptLines('Shop\nItem Qty Rate Amount\nApples 2 30.00 60.00\nRice 1 50.00 50.00\nTOTAL 110.00\nCash 110.00');
assert.equal(generic.length,2);
const apple=createReminderSuggestion({purchaseDate:'2026-12-03',product:findFoodKeeperMatch('Apple','Produce'),location:'Fridge'});
assert.equal(apple.kind,'estimated_storage_reminder');
assert.equal(apple.date,'2026-12-31');
const milk=createReminderSuggestion({purchaseDate:'2026-12-03',product:findFoodKeeperMatch('Milk','Dairy'),location:'Fridge',packaged:true});
assert.equal(milk.kind,'check_package_label');
assert.equal(milk.date,'');
console.log('Receipt regression checks passed');
const invoice = `Unpaid
SLEEK BILL
GSTIN: 27AAFCV2449G1Z7
Bill No: IN-15 Date: 23 - Jan - 2025
SN Item Qty Price Amt
1 Orange Powder 1 400.00 448.00
2 Walnuts 5% Tax 1 100.00 105.00
Item
3 Coin 3% Tax Item 1 100.00 103.00
4 Rose Water 1 150.00 150.00
5 Glicerene 1 50.00 50.00
6 Cheese 12% Tax 1 100.00 112.00
Item
Subtotal 6 ₹ 900.00
IGST at 0% 0.00
IGST at 3% 3.00
IGST at 5% 5.00
IGST at 12% 60.00
TOTAL ₹ 968.00`;
const {receiptIsUnpaid, needsFoodReview,currentMonthExpenseTotal,receiptReadyForAutoImport,parseReceiptTotals}=mod.exports;
const invoiceRows=parseReceiptLines(invoice);
console.log(invoiceRows.map(x=>[x.name,x.price]));
assert.equal(parseIndianReceiptDate(invoice),'2025-01-23');
assert.equal(parseReceiptTotal(invoice),968);
assert.equal(parseReceiptTotals(invoice).taxes,68);
assert.equal(invoiceRows.length,6);
assert.equal(invoiceRows[0].name,'Orange Powder');
assert.equal(invoiceRows[0].category,'Pantry');
assert.equal(invoiceRows[1].name,'Walnuts');
assert.equal(invoiceRows.reduce((t,x)=>t+x.price,0),968);
assert.equal(receiptIsUnpaid(invoice),true);
assert.equal(needsFoodReview('Coin'),true);
assert.equal(receiptReadyForAutoImport(invoiceRows.map(x=>({...x,include:true})),968,'2025-01-23',invoice,'2026-12-03'),false);
assert.equal(currentMonthExpenseTotal([{date:'2025-01-23',amount:968},{date:'2026-12-03',amount:343},{date:'',amount:27}], '2026-12-03'),343);
console.log('Invoice and monthly budget checks passed');
const corrupt = parseReceiptLines('CHENNAI - 63\nYou Have Saved 0.00\nCard Sale 0.00\nApple 1 30.00 30.00\nTOTAL 30.00');
assert.equal(corrupt.some(x=>/chennai|saved|card sale/i.test(x.name)),false);
assert.equal(corrupt.every(x=>x.confidence==='low'),true);
assert.equal(receiptReadyForAutoImport(corrupt.map(x=>({...x,include:true})),30,'2026-12-03','', '2026-12-03'),false);
console.log('Corrupted OCR auto-import guard passed');
const {receiptHasImportableGroceries}=mod.exports;
assert.equal(receiptHasImportableGroceries([{name:'Apple',include:true,confidence:'medium'}],''),true);
assert.equal(receiptHasImportableGroceries([{name:'Apple',include:true,confidence:'medium'}],'Unpaid'),false);
assert.equal(receiptHasImportableGroceries([{name:'Unknown',include:false,confidence:'low'}],''),false);
console.log('Automatic grocery import eligibility passed');
