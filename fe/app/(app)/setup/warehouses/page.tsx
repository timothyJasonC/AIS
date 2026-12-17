"use client";

import { EntityCrudPage } from "@/components/crud";

export default function WarehousesPage() {
  return (
    <EntityCrudPage
      title="Warehouse"
      description="Setup gudang"
      apiPath="/setup/warehouses"
      idParam="IDWarehouse"
      listQuery={{ field1: "IDWarehouse", field2: "All" }}
      columns={[
        { key: "id_warehouse", label: "Kode", className: "font-mono" },
        { key: "warehouse_name", label: "Nama Gudang" },
        { key: "keterangan_warehouse_type", label: "Tipe Gudang" },
        { key: "address", label: "Alamat" },
        { key: "nama_dati2", label: "Dati II" },
        { key: "kodepos", label: "Kodepos" },
        { key: "person_in_charge", label: "Penanggung Jawab" },
      ]}
      formFields={[
        { key: "IDWarehouse", label: "Kode Warehouse", half: true },
        { key: "WarehouseName", label: "Nama Gudang", required: true, half: true },
        { key: "WarehouseType", label: "Tipe Gudang", type: "select", refCode: "00008", half: true },
        { key: "WarehouseAddress", label: "Alamat" },
        { key: "IDNegara", label: "Negara", type: "select", half: true,
          optionsFrom: { path: "/setup/lookups", value: "kode", label: "keterangan", query: { name: "negara" } } },
        { key: "Dati2Warehouse", label: "Dati II", type: "select", half: true,
          optionsFrom: { path: "/setup/lookups", value: "kode", label: "keterangan", query: { name: "dati2" } } },
        { key: "KodeposWarehouse", label: "Kodepos", half: true },
        { key: "PersonInCharge", label: "Penanggung Jawab", half: true },
        { key: "DeskripsiWarehouse", label: "Deskripsi", type: "textarea" },
        { key: "StatusAktif", label: "Status", type: "checkbox" },
      ]}
    />
  );
}
