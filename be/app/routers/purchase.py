"""Purchase module router (service-layer; legacy purchase_* SPs dropped).

Purchase invoices are transaction_invoice rows with transaction_type=2.
"""
from fastapi import APIRouter

from ..core.doc_crud import DocSpec, register_doc

router = APIRouter()

INVOICE_TYPE = 2

register_doc(router, "/purchase/quotations", DocSpec(
    table="purchase_quotation", id_col="id_purchase_quotation", ref_code="PRQUO",
    date_col="purchase_quotation_date", title="Purchase Quotation",
    vendor_fk="id_vendor", terms_fk="payment_type", fob=None,
    details_table="purchase_quotation_item_details", required=("id_vendor",),
    list_cols=("id_purchase_quotation", "purchase_quotation_date", "id_vendor", "payment_type",
               "subtotal", "grand_total", "status_aktif", "status_otorisasi"),
))

register_doc(router, "/purchase/orders", DocSpec(
    table="purchase_order", id_col="id_purchase_order", ref_code="PRORD",
    date_col="purchase_order_date", title="Purchase Order",
    vendor_fk="id_vendor", terms_fk="payment_type",
    details_table="purchase_order_item_details",
    other_fees_table="purchase_order_other_fees", required=("id_vendor",),
    # legacy po_update_status_aktif_pq: consumed PQ (4) while a live PO
    # references it — AllAktif picker hides it (one2one)
    consumes=(("id_purchase_quotation", "purchase_quotation", "id_purchase_quotation", "", ""),),
    list_cols=("id_purchase_order", "id_purchase_quotation", "purchase_order_date", "shipment_date", "id_vendor",
               "payment_type", "fob", "grand_total", "status_aktif", "status_otorisasi"),
))

register_doc(router, "/purchase/receive-items", DocSpec(
    table="receive_item", id_col="id_receive_item", ref_code="RITEM",
    date_col="receive_item_date", title="Receive Item",
    vendor_fk="id_vendor", terms_fk=None,
    details_table="receive_item_item_details", required=("id_vendor",),
    # legacy ri_update_status_aktif_po: qty-aware — PO goes 5 (partially
    # received) / 4 (fully received) against live receive_item rows
    consumes=(("id_purchase_order", "purchase_order", "id_purchase_order", "qty",
               "purchase_order_item_details"),),
    # same as the delivery-order side: a receive-item line only stores base_price,
    # so a purchase invoice referenced to an RI bills off the PO line / the item's
    # vendor price (legacy receive_item_item_details_display join)
    price_from_source=("purchase_order_item_details", "id_purchase_order", "po_",
                       "item_purchase", "purchase_price"),
    wh_from_detail=("nama_warehouse", "receive_item_item_details", "id_receive_item", "warehouse"),
    po_received_sync=True,
    list_cols=("id_receive_item", "receive_item_date", "receipt_no", "shipment_date",
               "id_purchase_order", "id_vendor", "fob", "status_aktif", "status_otorisasi"),
))

register_doc(router, "/purchase/returns", DocSpec(
    table="purchase_return", id_col="id_purchase_return", ref_code="PRRET",
    date_col="purchase_return_date", title="Purchase Return",
    vendor_fk="id_vendor", terms_fk=None, fob=None,
    details_table="purchase_return_item_details", required=("id_vendor",),
    list_cols=("id_purchase_return", "purchase_return_date", "id_transaction_invoice",
               "id_vendor", "subtotal", "grand_total", "status_aktif", "status_otorisasi"),
))

register_doc(router, "/purchase/invoices", DocSpec(
    table="transaction_invoice", id_col="id_transaction_invoice", ref_code="TRINV",
    date_col="transaction_invoice_date", title="Purchase Invoice",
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
