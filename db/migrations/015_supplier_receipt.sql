-- Stage 4 of form FR/IG/ALL/QA/QUAC/001 Rev.01, "Diterima supplier": when the supplier confirmed they received the NCF.
-- Purchasing records it from the supplier's confirmation (email or phone); it does not change the response clock,
-- which still runs from sent_at (stage 3) to responded_at (stage 5).
alter table supplier_request
  add column supplier_received_at timestamptz,
  add column receipt_recorded_by  bigint references app_user,
  add column receipt_recorded_at  timestamptz,
  add constraint supplier_request_receipt_recorded_ck
    check (supplier_received_at is null or (receipt_recorded_by is not null and receipt_recorded_at is not null));
