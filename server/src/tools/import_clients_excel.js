import { randomBytes } from "node:crypto";
import { createRequire } from "node:module";
import path from "node:path";
import bcrypt from "bcryptjs";
import { pool, query } from "../db/pool.js";
import { runMigrations } from "../db/migrate.js";

const require = createRequire(import.meta.url);

function loadXlsx() {
  const candidates = [
    "xlsx",
    path.resolve(process.cwd(), "../../GreeProfessional/client/node_modules/xlsx"),
    path.resolve(process.cwd(), "../../../GreeProfessional/client/node_modules/xlsx"),
  ];
  for (const mod of candidates) {
    try {
      return require(mod);
    } catch {
      // try next
    }
  }
  throw new Error("Could not find 'xlsx' package. Install it with: npm install xlsx");
}

const EXCEL_ERROR_RE = /^#(NAME\?|REF!|VALUE!|N\/A|DIV\/0!|NUM!|NULL!)$/i;

function cleanStr(val) {
  if (val === null || val === undefined) return null;
  const s = String(val).trim();
  if (!s || EXCEL_ERROR_RE.test(s)) return null;
  return s;
}

function cleanNum(val, fallback = null) {
  if (val === null || val === undefined || val === "") return fallback;
  if (typeof val === "number") return Number.isFinite(val) ? val : fallback;
  const s = String(val).trim();
  if (!s || EXCEL_ERROR_RE.test(s)) return fallback;
  const n = Number(s.replace(/,/g, ""));
  return Number.isFinite(n) ? n : fallback;
}

function cleanInt(val, fallback = 0) {
  const n = cleanNum(val, fallback);
  return n === null ? fallback : Math.round(n);
}

function cleanDate(val, XLSX) {
  if (val === null || val === undefined || val === "") return null;
  if (typeof val === "number" && val > 20000 && val < 80000) {
    const parsed = XLSX.SSF.parse_date_code(val);
    if (parsed && parsed.y && parsed.m && parsed.d) {
      const mm = String(parsed.m).padStart(2, "0");
      const dd = String(parsed.d).padStart(2, "0");
      return `${parsed.y}-${mm}-${dd}`;
    }
  }
  const s = cleanStr(val);
  if (!s) return null;
  const d = new Date(s);
  if (Number.isNaN(d.getTime())) return null;
  return d.toISOString().slice(0, 10);
}

async function main() {
  const filePath = process.argv[2];
  if (!filePath) {
    console.error("Usage: node src/tools/import_clients_excel.js <path-to-xlsx>");
    process.exit(1);
  }

  const XLSX = loadXlsx();
  await runMigrations();

  const roleRes = await query("select id from roles where name = 'client' limit 1");
  const clientRoleId = roleRes.rows[0]?.id ?? null;
  const defaultPasswordHash = await bcrypt.hash(randomBytes(12).toString("base64url"), 10);

  const wb = XLSX.readFile(filePath, { cellDates: false });
  const sheetName = wb.SheetNames.includes("Klientet") ? "Klientet" : wb.SheetNames[0];
  const ws = wb.Sheets[sheetName];
  const rows = XLSX.utils.sheet_to_json(ws, { header: 1, defval: null, raw: true });

  // Row 0 = group headers, Row 1 = column headers, Row 2+ = data
  let imported = 0;
  let skipped = 0;

  for (let i = 2; i < rows.length; i++) {
    const r = rows[i];
    if (!r || r.length === 0) continue;

    const clientCode = cleanStr(r[0]);
    const name = cleanStr(r[1]);
    if (!clientCode && !name) {
      skipped++;
      continue;
    }

    const phone = cleanStr(r[2]);
    const rawType = cleanStr(r[3]);
    const clientType = rawType ? rawType.toLowerCase() : "individual";
    const purchasesCount = cleanInt(r[4], 0);
    const firstInvoiceDate = cleanDate(r[5], XLSX);
    const lastInvoiceDate = cleanDate(r[6], XLSX);
    const yearsAsClient = cleanNum(r[7], null);
    const maintenanceContract = cleanStr(r[8]) ?? "No";
    const productsBought = cleanStr(r[9]);
    const systemClasses = cleanStr(r[10]);
    const residentialCommercial = cleanStr(r[11]);
    const finalUse = cleanStr(r[12]);
    const totalSpent = cleanNum(r[13], 0);
    const avgPurchase = cleanNum(r[14], 0);
    const largestInvoice = cleanNum(r[15], 0);
    const possibleReseller = cleanStr(r[16]);
    const latestWarrantyEnd = cleanDate(r[17], XLSX);
    const unitsInWarranty = cleanInt(r[18], 0);
    const nextMaintenanceDue = cleanDate(r[19], XLSX);
    const nextMaintenanceTask = cleanStr(r[20]);
    const upcomingTasks12m = cleanInt(r[21], 0);
    const serviceTicketsCount = cleanInt(r[22], 0);
    const segmentTag = cleanStr(r[23]);
    const followupPriority = cleanStr(r[24]);
    const email = cleanStr(r[25]);
    const addressOrCity = cleanStr(r[26]);
    const preferredTechnician = cleanStr(r[27]);
    const loyaltyPoints = cleanInt(r[28], 0);
    const notes = cleanStr(r[29]);

    await query(
      `insert into client (
        client_code, name, last_name, phone_number, client_type,
        purchases_count, first_invoice_date, last_invoice_date, years_as_client,
        maintenance_contract, products_bought, system_classes, residential_commercial,
        final_use, total_spent, avg_purchase, largest_invoice, possible_reseller,
        latest_warranty_end, units_in_warranty, next_maintenance_due, next_maintenance_task,
        upcoming_tasks_12m, service_tickets_count, segment_tag, followup_priority,
        email, address, preferred_technician, loyalty_points, notes,
        role_id, password, must_change_password
      ) values (
        $1, $2, '', $3, $4,
        $5, $6, $7, $8,
        $9, $10, $11, $12,
        $13, $14, $15, $16, $17,
        $18, $19, $20, $21,
        $22, $23, $24, $25,
        $26, $27, $28, $29, $30,
        $31, $32, true
      )
      on conflict (client_code) where client_code is not null do update set
        name = excluded.name,
        phone_number = coalesce(excluded.phone_number, client.phone_number),
        client_type = excluded.client_type,
        purchases_count = excluded.purchases_count,
        first_invoice_date = excluded.first_invoice_date,
        last_invoice_date = excluded.last_invoice_date,
        years_as_client = excluded.years_as_client,
        maintenance_contract = excluded.maintenance_contract,
        products_bought = excluded.products_bought,
        system_classes = excluded.system_classes,
        residential_commercial = excluded.residential_commercial,
        final_use = excluded.final_use,
        total_spent = excluded.total_spent,
        avg_purchase = excluded.avg_purchase,
        largest_invoice = excluded.largest_invoice,
        possible_reseller = excluded.possible_reseller,
        latest_warranty_end = excluded.latest_warranty_end,
        units_in_warranty = excluded.units_in_warranty,
        next_maintenance_due = excluded.next_maintenance_due,
        next_maintenance_task = excluded.next_maintenance_task,
        upcoming_tasks_12m = excluded.upcoming_tasks_12m,
        service_tickets_count = excluded.service_tickets_count,
        segment_tag = excluded.segment_tag,
        followup_priority = excluded.followup_priority,
        email = coalesce(excluded.email, client.email),
        address = coalesce(excluded.address, client.address),
        preferred_technician = coalesce(excluded.preferred_technician, client.preferred_technician),
        loyalty_points = excluded.loyalty_points,
        notes = coalesce(excluded.notes, client.notes),
        updated_at = now()`,
      [
        clientCode,
        name ?? clientCode,
        phone,
        clientType,
        purchasesCount,
        firstInvoiceDate,
        lastInvoiceDate,
        yearsAsClient,
        maintenanceContract,
        productsBought,
        systemClasses,
        residentialCommercial,
        finalUse,
        totalSpent,
        avgPurchase,
        largestInvoice,
        possibleReseller,
        latestWarrantyEnd,
        unitsInWarranty,
        nextMaintenanceDue,
        nextMaintenanceTask,
        upcomingTasks12m,
        serviceTicketsCount,
        segmentTag,
        followupPriority,
        email,
        addressOrCity,
        preferredTechnician,
        loyaltyPoints,
        notes,
        clientRoleId,
        defaultPasswordHash,
      ],
    );
    imported++;
  }

  console.log(`Imported/updated ${imported} clients (skipped ${skipped} empty rows).`);
}

main()
  .catch((err) => {
    console.error("Client import failed:", err);
    process.exitCode = 1;
  })
  .finally(() => pool.end());
