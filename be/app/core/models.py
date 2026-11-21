"""SQLAlchemy models.

Two groups:

1. ORM entities we own (remake_users) or query ad-hoc (master tables, doc
   headers for dashboards, ref_umum_detil dropdowns). Legacy tables are mapped
   with ONLY the columns the backend actually touches — SQLAlchemy happily
   selects a partial column set from the real tables.

2. Core Table objects for views (view_all_transaksi) — no primary key needed,
   avoids ORM identity-map collapsing of multi-line GL rows.

Schema is NOT managed here (it comes from the legacy dump); only
`remake_users` is created by the app (idempotently, in seed.py).
"""
from datetime import date, datetime

from sqlalchemy import (
    Date,
    DateTime,
    Integer,
    Numeric,
    String,
    Table,
    Column,
    MetaData,
    func,
)
from sqlalchemy.orm import DeclarativeBase, Mapped, mapped_column


class Base(DeclarativeBase):
    pass


# ---------- app-owned table ----------

class RemakeUsers(Base):
    __tablename__ = "remake_users"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    username: Mapped[str] = mapped_column(String(50), unique=True)
    password_hash: Mapped[str] = mapped_column(String(100))
    fullname: Mapped[str] = mapped_column(String(100), default="")
    role: Mapped[str] = mapped_column(String(20), default="user")
    id_kantor: Mapped[str] = mapped_column(String(8))
    id_cabang: Mapped[str] = mapped_column(String(6))
    created_at: Mapped[datetime] = mapped_column(DateTime, server_default=func.now())


# ---------- legacy reference lookup ----------

class RefUmumDetil(Base):
    __tablename__ = "ref_umum_detil"

    kode_referensi_umum: Mapped[str] = mapped_column("Kode_Referensi_Umum", String(5), primary_key=True)
    kode: Mapped[str] = mapped_column("Kode", String(20), primary_key=True)
    keterangan: Mapped[str | None] = mapped_column("Keterangan", String(150))


# ---------- legacy master tables (query subset) ----------

class _ScopedBase(Base):
    """Base mapping the kantor/cabang scoping + soft-delete columns."""

    __abstract__ = True

    id_kantor: Mapped[str] = mapped_column(String(8), primary_key=True)
    id_cabang: Mapped[str] = mapped_column(String(6), primary_key=True)


class Item(_ScopedBase):
    __tablename__ = "item"
    id_item: Mapped[str] = mapped_column(String(20), primary_key=True)
    status_data: Mapped[int | None] = mapped_column(Integer)
    # stock snapshot maintained by legacy triggers/SPs — used for dashboard value
    current_qty: Mapped[float | None] = mapped_column(Numeric(20, 6))
    current_price: Mapped[float | None] = mapped_column(Numeric(20, 6))


class Customer(_ScopedBase):
    __tablename__ = "customer"
    status_data: Mapped[int | None] = mapped_column(Integer)


class Vendor(_ScopedBase):
    __tablename__ = "vendor"
    status_data: Mapped[int | None] = mapped_column(Integer)


class _DocBase(_ScopedBase):
    __abstract__ = True

    status_otorisasi: Mapped[int | None] = mapped_column(Integer)
    status_data: Mapped[int | None] = mapped_column(Integer)


class SalesQuotation(_DocBase):
    __tablename__ = "sales_quotation"


class SalesOrder(_DocBase):
    __tablename__ = "sales_order"


class DeliveryOrder(_DocBase):
    __tablename__ = "delivery_order"


class TransactionInvoice(_DocBase):
    __tablename__ = "transaction_invoice"


class SalesReturn(_DocBase):
    __tablename__ = "sales_return"


class PurchaseQuotation(_DocBase):
    __tablename__ = "purchase_quotation"


class PurchaseOrder(_DocBase):
    __tablename__ = "purchase_order"


class ReceiveItem(_DocBase):
    __tablename__ = "receive_item"


class PurchaseReturn(_DocBase):
    __tablename__ = "purchase_return"


class ItemTransfer(_DocBase):
    __tablename__ = "item_transfer"


class ItemAdjustment(_DocBase):
    __tablename__ = "item_adjustment"


class ItemOpeningBalance(_ScopedBase):
    """Opening-balance rows — the stock figures the demo actually has.
    (`item_saldo`, the GL-side ledger, is only fed by the posting module.)"""

    __tablename__ = "item_opening_balance"

    id_item: Mapped[str] = mapped_column(String(20), primary_key=True)
    reg_no: Mapped[int] = mapped_column(Integer, primary_key=True)
    id_warehouse: Mapped[str | None] = mapped_column(String(6))
    tanggal: Mapped[date | None] = mapped_column(Date)
    qty: Mapped[float | None] = mapped_column(Numeric(20, 6))
    unit_price: Mapped[float | None] = mapped_column(Numeric(20, 6))
    total: Mapped[float | None] = mapped_column(Numeric(20, 6))
    flag_data: Mapped[int | None] = mapped_column(Integer)


# ---------- views (Core, not ORM) ----------

view_meta = MetaData()

view_all_transaksi = Table(
    "view_all_transaksi",
    view_meta,
    Column("id_kantor", String(8)),
    Column("id_cabang", String(6)),
    Column("tanggal_transaksi", Date),
    Column("kode_transaksi", String(20)),
    Column("no_dokumen", String(20)),
    Column("keterangan", String(300)),
    Column("acc_debit", String(21)),
    Column("acc_credit", String(21)),
    Column("account_no", String(21)),
    Column("account_name", String(100)),
    Column("account_class", String(2)),
    Column("nominal", Numeric(20, 2)),
    Column("nominal_transaksi", Numeric(20, 2)),
    Column("reg_no", Integer),
)
