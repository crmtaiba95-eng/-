import type {
  CompanySettings,
  InventoryIssue,
  PurchaseOrder,
  Quote
} from '../types/erp';
import { currencyLabel, escHtml, fmt, getLocalDateStr, safeImg, totals } from './utils';

function triggerPrintStage(html: string): void {
  const existing = document.getElementById('erpPrintStage');
  if (existing) existing.remove();

  const stage = document.createElement('div');
  stage.id = 'erpPrintStage';
  stage.innerHTML = html;
  document.body.appendChild(stage);
  document.body.classList.add('printing-erp');

  const cleanup = () => {
    document.body.classList.remove('printing-erp');
    if (stage.parentNode) stage.remove();
    window.removeEventListener('afterprint', cleanup);
  };
  window.addEventListener('afterprint', cleanup, { once: true });

  const imgs = Array.from(stage.querySelectorAll('img'));
  Promise.all(
    imgs.map(img =>
      img.complete
        ? Promise.resolve()
        : new Promise<void>(res => {
            img.onload = () => res();
            img.onerror = () => res();
          })
    )
  ).then(() => setTimeout(() => window.print(), 120));
}

export function printQuoteDocument(q: Quote, company: CompanySettings, resolvedImages: Record<string, string> = {}) {
  const money = (n: number) => `${fmt(n)} ${escHtml(currencyLabel(q.currency))}`;
  const field = (label: string, val?: string) =>
    `<div class="pr-field"><b>${escHtml(label)}</b><span>${escHtml(val || '—')}</span></div>`;
  const logo = safeImg(company.logo) ? `<img class="pr-logo" src="${escHtml(safeImg(company.logo))}" alt="شعار">` : '';

  const rows = (q.items || [])
    .map((it, idx) => {
      const imgSrc = safeImg(it.image || (it.imageId ? resolvedImages[it.imageId] : ''));
      return `
        <tr>
          <td style="width:24mm">${imgSrc ? `<img class="pr-img" src="${escHtml(imgSrc)}" alt="صورة ${idx + 1}">` : '<span style="color:#94a3b8;font-size:7.5px">لا توجد صورة</span>'}</td>
          <td class="pr-desc">${escHtml(it.desc || '—')}</td>
          <td>${fmt(it.qty)}</td>
          <td>${escHtml(it.unit || '—')}</td>
          <td>${money(it.price)}</td>
          <td><b>${money((+it.qty || 0) * (+it.price || 0))}</b></td>
        </tr>
      `;
    })
    .join('');

  const t = q.totals || totals(q.items || [], q.discount, q.tax);

  triggerPrintStage(`
    <header class="pr-header">
      <div class="pr-brand">
        ${logo}
        <div>
          <p class="pr-company">${escHtml(company.companyName || 'اسم الشركة')}</p>
          <div class="pr-meta-sub">${escHtml(company.companyWeb || '')}${company.companyContact ? '<br>' + escHtml(company.companyContact) : ''}</div>
        </div>
      </div>
      <div class="pr-title">
        <small>QUOTATION / عرض سعر مورد</small>
        <h1>${escHtml(q.no)}</h1>
      </div>
    </header>
    <section class="pr-panels">
      <div class="pr-panel">
        <h2>بيانات العرض</h2>
        <div class="pr-fields">
          ${field('مرجع RFQ', q.rfq)}
          ${field('رقم العرض', q.no)}
          ${field('تاريخ العرض', q.date)}
          ${field('العملة', currencyLabel(q.currency))}
          ${field('صلاحية العرض', q.validity)}
          ${field('مدة التوريد', q.delivery)}
        </div>
      </div>
      <div class="pr-panel">
        <h2>بيانات المورد</h2>
        <div class="pr-fields">
          ${field('اسم المورد', q.supplier)}
          ${field('الشخص المسؤول', q.contact)}
          ${field('الهاتف', q.phone)}
          ${field('البريد الإلكتروني', q.email)}
          ${field('شروط الدفع', q.payment)}
          ${field('بلد المنشأ', q.origin)}
        </div>
      </div>
    </section>
    <table>
      <thead>
        <tr>
          <th style="width:24mm">الصورة</th>
          <th>الوصف والمواصفات</th>
          <th style="width:16mm">الكمية</th>
          <th style="width:20mm">الوحدة</th>
          <th style="width:28mm">سعر الوحدة</th>
          <th style="width:30mm">الإجمالي</th>
        </tr>
      </thead>
      <tbody>${rows}</tbody>
    </table>
    <section class="pr-bottom">
      <div class="pr-notes">
        <b>ملاحظات وشروط إضافية:</b><br>
        ${escHtml(q.notes || 'لا توجد ملاحظات إضافية')}
      </div>
      <div class="pr-totals">
        <div class="pr-total-row"><span>المجموع الفرعي</span><b>${money(t.sub)}</b></div>
        <div class="pr-total-row"><span>الخصم</span><b>${money(t.disc)}</b></div>
        <div class="pr-total-row"><span>الضريبة (${fmt(q.tax)}%)</span><b>${money(t.taxv)}</b></div>
        <div class="pr-total-row final"><span>الإجمالي النهائي</span><b>${money(t.total)}</b></div>
      </div>
    </section>
    <section class="pr-signs">
      <div class="pr-sign"><b>إعداد مسؤول المشتريات</b><span>الاسم والتوقيع</span></div>
      <div class="pr-sign"><b>مراجعة الإدارة</b><span>الاسم والتوقيع</span></div>
      <div class="pr-sign"><b>اعتماد الشركة</b><span>التوقيع والختم</span></div>
    </section>
    <footer class="pr-footer">
      <span>${escHtml(company.companyName || 'اسم الشركة')} · نظام إدارة المشتريات</span>
      <span>RFQ: ${escHtml(q.rfq)} · رقم العرض: ${escHtml(q.no)}</span>
    </footer>
  `);
}

export function printPurchaseOrderDocument(po: PurchaseOrder, company: CompanySettings, resolvedImages: Record<string, string> = {}) {
  const money = (n: number) => `${fmt(n)} ${escHtml(currencyLabel(po.currency))}`;
  const field = (label: string, val?: string) =>
    `<div class="pr-field"><b>${escHtml(label)}</b><span>${escHtml(val || '—')}</span></div>`;
  const logo = safeImg(company.logo) ? `<img class="pr-logo" src="${escHtml(safeImg(company.logo))}" alt="شعار">` : '';

  const rows = (po.items || [])
    .map((it, idx) => {
      const imgSrc = safeImg(it.image || (it.imageId ? resolvedImages[it.imageId] : ''));
      return `
        <tr>
          <td style="width:24mm">${imgSrc ? `<img class="pr-img" src="${escHtml(imgSrc)}" alt="صورة ${idx + 1}">` : '<span style="color:#94a3b8;font-size:7.5px">لا توجد صورة</span>'}</td>
          <td class="pr-desc">${escHtml(it.desc || '—')}</td>
          <td>${fmt(it.qty)}</td>
          <td>${escHtml(it.unit || '—')}</td>
          <td>${money(it.price)}</td>
          <td><b>${money((+it.qty || 0) * (+it.price || 0))}</b></td>
        </tr>
      `;
    })
    .join('');

  const t = po.totals || totals(po.items || [], po.discount, po.tax);

  triggerPrintStage(`
    <header class="pr-header is-po">
      <div class="pr-brand">
        ${logo}
        <div>
          <p class="pr-company">${escHtml(company.companyName || 'اسم الشركة')}</p>
          <div class="pr-meta-sub">${escHtml(company.companyWeb || '')}${company.companyContact ? '<br>' + escHtml(company.companyContact) : ''}</div>
        </div>
      </div>
      <div class="pr-title">
        <small style="color:#059669">OFFICIAL PURCHASE ORDER / أمر شراء رسمي</small>
        <h1>${escHtml(po.poNumber)}</h1>
      </div>
    </header>
    <section class="pr-panels">
      <div class="pr-panel">
        <h2>بيانات أمر الشراء</h2>
        <div class="pr-fields">
          ${field('رقم الأمر PO', po.poNumber)}
          ${field('تاريخ الإصدار', po.date)}
          ${field('مرجع RFQ', po.rfq)}
          ${field('رقم العرض المعتمد', po.quoteNo)}
          ${field('العملة', currencyLabel(po.currency))}
          ${field('مدة التوريد', po.delivery)}
        </div>
      </div>
      <div class="pr-panel">
        <h2>بيانات المورد المعتمد</h2>
        <div class="pr-fields">
          ${field('اسم المورد', po.supplier)}
          ${field('الشخص المسؤول', po.contact)}
          ${field('الهاتف', po.phone)}
          ${field('البريد الإلكتروني', po.email)}
          ${field('شروط الدفع', po.payment)}
          ${field('بلد المنشأ', po.origin)}
        </div>
      </div>
    </section>
    <table>
      <thead>
        <tr>
          <th style="width:24mm">الصورة</th>
          <th>وصف الصنف والمواصفات المعتمدة</th>
          <th style="width:16mm">الكمية</th>
          <th style="width:20mm">الوحدة</th>
          <th style="width:28mm">سعر الوحدة</th>
          <th style="width:30mm">الإجمالي</th>
        </tr>
      </thead>
      <tbody>${rows}</tbody>
    </table>
    <section class="pr-bottom">
      <div class="pr-notes">
        <b>شروط التوريد وملاحظات أمر الشراء:</b><br>
        ${escHtml(po.notes || 'يلتزم المورد بتوريد الأصناف حسب المواصفات والكميات المعتمدة.')}
      </div>
      <div class="pr-totals">
        <div class="pr-total-row"><span>المجموع الفرعي</span><b>${money(t.sub)}</b></div>
        <div class="pr-total-row"><span>الخصم</span><b>${money(t.disc)}</b></div>
        <div class="pr-total-row"><span>الضريبة (${fmt(po.tax)}%)</span><b>${money(t.taxv)}</b></div>
        <div class="pr-total-row final"><span>الإجمالي النهائي للأمر</span><b>${money(t.total)}</b></div>
      </div>
    </section>
    <section class="pr-signs">
      <div class="pr-sign"><b>إعداد مسؤول المشتريات</b><span>الاسم والتوقيع</span></div>
      <div class="pr-sign"><b>مراجعة الإدارة المالية</b><span>الاسم والتوقيع</span></div>
      <div class="pr-sign"><b>اعتماد المدير العام</b><span>التوقيع والختم الرسمي</span></div>
    </section>
    <footer class="pr-footer">
      <span>${escHtml(company.companyName || 'اسم الشركة')} · Official Purchase Order</span>
      <span>رقم الأمر: ${escHtml(po.poNumber)} · مرجع RFQ: ${escHtml(po.rfq || '—')}</span>
    </footer>
  `);
}

export function printDeliveryVoucherDocument(voucher: InventoryIssue, company: CompanySettings) {
  const logo = safeImg(company.logo) ? `<img class="pr-logo" src="${escHtml(safeImg(company.logo))}" alt="شعار">` : '';
  const field = (label: string, val?: string) =>
    `<div class="pr-field"><b>${escHtml(label)}</b><span>${escHtml(val || '—')}</span></div>`;

  const rows = (voucher.items || [])
    .map(
      (item, idx) => `
      <tr>
        <td style="width:14mm">${idx + 1}</td>
        <td class="pr-desc">${escHtml(item.itemName)}</td>
        <td style="width:28mm">${escHtml(item.unit)}</td>
        <td style="width:32mm"><b>${fmt(item.quantity)}</b></td>
      </tr>
    `
    )
    .join('');

  triggerPrintStage(`
    <header class="pr-header is-dv">
      <div class="pr-brand">
        ${logo}
        <div>
          <p class="pr-company">${escHtml(company.companyName || 'اسم الشركة')}</p>
          <div class="pr-meta-sub">${escHtml(company.companyWeb || '')}${company.companyContact ? '<br>' + escHtml(company.companyContact) : ''}</div>
        </div>
      </div>
      <div class="pr-title">
        <small>WAREHOUSE DELIVERY VOUCHER / إذن تسليم مواد</small>
        <h1>${escHtml(voucher.voucherNo)}</h1>
      </div>
    </header>
    <div class="pr-panel" style="margin-bottom:10px">
      <div class="pr-fields">
        ${field('تاريخ الإذن', voucher.date)}
        ${field('القسم الطالب', voucher.department)}
        ${field('مرجع الطلب', voucher.requestRef)}
        ${field('اسم المستلم', voucher.recipient)}
        ${field('أمين المستودع / المسلم', voucher.issuer)}
        ${field('بيان الطلب', voucher.requestTitle)}
      </div>
    </div>
    <table>
      <thead>
        <tr>
          <th style="width:14mm">م</th>
          <th>الصنف المصروف</th>
          <th style="width:28mm">الوحدة</th>
          <th style="width:32mm">الكمية المصروفة</th>
        </tr>
      </thead>
      <tbody>${rows}</tbody>
    </table>
    <div class="pr-notes" style="min-height:16mm">
      <b>ملاحظات:</b><br>${escHtml(voucher.notes || '—')}
    </div>
    <section class="pr-signs">
      <div class="pr-sign"><b>أمين المستودع / المسلم</b><br>${escHtml(voucher.issuer)}<span>التوقيع</span></div>
      <div class="pr-sign"><b>المستلم</b><br>${escHtml(voucher.recipient)}<span>التوقيع</span></div>
      <div class="pr-sign"><b>مسؤول القسم</b><br>${escHtml(voucher.department)}<span>التوقيع والختم</span></div>
    </section>
    <footer class="pr-footer">
      <span>${escHtml(company.companyName || 'اسم الشركة')} · إذن تسليم مواد</span>
      <span>${escHtml(voucher.voucherNo)} · ${escHtml(voucher.date)}</span>
    </footer>
  `);
}

export function printHtmlTableReport(
  title: string,
  subtitle: string,
  headers: string[],
  rows: (string | number)[][],
  company: CompanySettings
) {
  const logo = safeImg(company.logo) ? `<img class="pr-logo" src="${escHtml(safeImg(company.logo))}" alt="شعار">` : '';
  triggerPrintStage(`
    <header class="pr-header">
      <div class="pr-brand">
        ${logo}
        <div>
          <p class="pr-company">${escHtml(company.companyName || 'اسم الشركة')}</p>
          <div class="pr-meta-sub">${escHtml(subtitle)}</div>
        </div>
      </div>
      <div class="pr-title">
        <small>INTERNAL REPORT / تقرير تشغيلي</small>
        <h1>${escHtml(title)}</h1>
      </div>
    </header>
    <table>
      <thead><tr>${headers.map(h => `<th>${escHtml(h)}</th>`).join('')}</tr></thead>
      <tbody>
        ${
          rows.length
            ? rows.map(r => `<tr>${r.map(c => `<td>${escHtml(c)}</td>`).join('')}</tr>`).join('')
            : `<tr><td colspan="${headers.length}">لا توجد بيانات مطابقة</td></tr>`
        }
      </tbody>
    </table>
    <footer class="pr-footer">
      <span>${escHtml(company.companyName || 'اسم الشركة')} · تقرير داخلي</span>
      <span>تاريخ الطباعة: ${escHtml(getLocalDateStr())}</span>
    </footer>
  `);
}
