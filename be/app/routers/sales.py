"""Sales flow router: Quotation -> Order -> Delivery Order -> Invoice, plus Returns.

Now 100% service-layer (`core/doc_crud.py`) — the legacy transaction_invoice_*
and sales_* stored procedures are gone. Sales invoices are transaction_invoice
rows with transaction_type=1; the counter TRINV is shared with purchase
invoices exactly like the legacy app.
"""
from fastapi import APIRouter

from ..core.doc_crud import DocSpec, register_doc

router = APIRouter()

INVOICE_TYPE = 1

register_doc(router, "/sales/quotations", DocSpec(
    table="sales_quotation", id_col="id_sales_quotation", ref_code="SLQUO",
    date_col="sales_quotation_date", title="Sales Quotation",
    customer_fk="id_customer", terms_fk="payment_type", fob=None,
    details_table="sales_quotation_item_details", required=("id_customer",),
    list_cols=("id_sales_quotation", "sales_quotation_date", "id_customer", "payment_type",
               "subtotal", "total_vat", "grand_total", "status_aktif", "status_otorisasi"),
))

register_doc(router, "/sales/orders", DocSpec(
    table="sales_order", id_col="id_sales_order", ref_code="SLORD",
    date_col="sales_order_date", title="Sales Order",
    customer_fk="id_customer", terms_fk="payment_type",
    details_table="sales_order_item_details",
    other_fees_table="sales_order_other_fees", required=("id_customer",),
    # legacy so_update_status_aktif_sq: the source quotation is consumed (4)
    # while a live SO references it — AllAktif pickers then hide it (one2one)
    consumes=(("id_sales_quotation", "sales_quotation", "id_sales_quotation", "", ""),),
    list_cols=("id_sales_order", "id_sales_quotation", "sales_order_date", "po_number", "fob",
               "id_customer", "payment_type", "subtotal", "total_vat", "grand_total",
               "status_aktif", "status_otorisasi"),
    search_cols=("po_number",),
))

register_doc(router, "/sales/delivery-orders", DocSpec(
    table="delivery_order", id_col="id_delivery_order", ref_code="DLORD",
    date_col="delivery_order_date", title="Delivery Order",
    customer_fk="id_customer", terms_fk=None,
    details_table="delivery_order_item_details", required=("id_customer",),
    # legacy do_update_status_aktif_so: qty-aware — SO goes 5 (partially
    # delivered) / 4 (fully delivered) against live DO rows
    consumes=(("id_sales_order", "sales_order", "id_sales_order", "qty",
               "sales_order_item_details"),),
    synth_totals=(("so_total_price", "sales_order", "id_sales_order", "id_sales_order", "grand_total"),),
    # DO lines have no price of their own — an invoice referenced to a DO gets
    # its money from the SO line / item default (legacy
    # delivery_order_item_details_display join)
    price_from_source=("sales_order_item_details", "id_sales_order", "so_",
                       "item_sales", "default_selling_price"),
    wh_from_detail=("nama_warehouse", "delivery_order_item_details", "id_delivery_order", "warehouse"),
    list_cols=("id_delivery_order", "id_sales_order", "delivery_order_date", "po_number",
               "fob", "id_customer", "shipment_date", "status_aktif", "status_otorisasi"),
    search_cols=("po_number",),
))

register_doc(router, "/sales/returns", DocSpec(
    table="sales_return", id_col="id_sales_return", ref_code="SLRET",
    date_col="sales_return_date", title="Sales Return",
    customer_fk="id_customer", terms_fk=None, fob=None,
    details_table="sales_return_item_details", required=("id_customer",),
    list_cols=("id_sales_return", "id_transaction_invoice", "sales_return_date", "id_customer",
               "subtotal", "total_vat", "grand_total", "status_aktif", "status_otorisasi"),
))

register_doc(router, "/sales/invoices", DocSpec(
    table="transaction_invoice", id_col="id_transaction_invoice", ref_code="TRINV",
    date_col="transaction_invoice_date", title="Sales Invoice",
    invoice_type=INVOICE_TYPE, partner_fk="id_customer_and_vendor",
    terms_fk="payment_type",
    details_table="transaction_invoice_item_details",
    other_fees_table="transaction_invoice_other_fees",
    required=("id_customer_and_vendor",),
    list_cols=("id_transaction_invoice", "po_and_invoice_number", "transaction_invoice_date",
               "id_customer_and_vendor", "payment_type", "fob", "subtotal", "total_vat",
               "grand_total", "total_paid", "status_aktif", "status_otorisasi"),
    search_cols=("po_and_invoice_number",),
))
