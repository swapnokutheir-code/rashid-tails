import "dotenv/config";
import express from "express";
import path from "path";
import fs from "fs";
import crypto from "crypto";
import { fileURLToPath } from "url";
import { GoogleGenAI, Type, type FunctionDeclaration } from "@google/genai";
import QRCode from "qrcode";

const DEFAULT_OWNER_PHOTO = "/assets/aistudio/file_000000009100821180f0187881aef125_356de7fc.png";
const OWNER_PHONE_DEFAULT = "+8801721942124";
const OWNER_WHATSAPP_DEFAULT = "8801721942124";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const app = express();
app.set("trust proxy", true);
app.use((_req, res, next) => {
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.setHeader("Referrer-Policy", "strict-origin-when-cross-origin");
  next();
});
app.use(express.json({ limit: "25mb" }));

const ai = new GoogleGenAI({
  apiKey: process.env.GEMINI_API_KEY,
  httpOptions: {
    headers: {
      "User-Agent": "aistudio-build",
    },
  },
});

const ttsAi = new GoogleGenAI({
  apiKey: process.env.GEMINI_API_KEY,
  apiVersion: "v1beta",
  httpOptions: {
    headers: {
      "User-Agent": "aistudio-build",
    },
  },
});

function normalizePhone(val: string): string {
  const digits = String(val || "").replace(/[^0-9]/g, "");
  if (digits.startsWith("880") && digits.length === 13) {
    return digits.slice(2); // "01721942124"
  }
  if (digits.length === 10 && digits.startsWith("1")) {
    return `0${digits}`;
  }
  return digits;
}

const DB_PATH = path.resolve(__dirname, "database.json");

function hashPassword(password: string, existingSalt?: string): string {
  const salt = existingSalt || crypto.randomBytes(16).toString("hex");
  const derived = crypto.scryptSync(password, salt, 64).toString("hex");
  return `${salt}:${derived}`;
}

function verifyPassword(password: string, storedHash: string): boolean {
  const parts = storedHash.split(":");
  if (parts.length !== 2) return false;
  const [salt, keyHex] = parts;
  const derived = crypto.scryptSync(password, salt, 64);
  const storedBuf = Buffer.from(keyHex, "hex");
  if (derived.length !== storedBuf.length) return false;
  return crypto.timingSafeEqual(derived, storedBuf);
}

let runtimeAuthSecret = process.env.AUTH_SECRET || "";
const loginAttempts = new Map<string, { count: number; resetAt: number }>();
const revokedTokens = new Set<string>();

function createSessionToken(user: { id: string; email: string; role: string; name: string }, secret: string): string {
  const payload = {
    uid: user.id,
    email: user.email,
    role: user.role,
    name: user.name,
    jti: crypto.randomBytes(8).toString("hex"),
    exp: Date.now() + 1000 * 60 * 60 * 12,
  };
  const encoded = Buffer.from(JSON.stringify(payload)).toString("base64url");
  const sig = crypto.createHmac("sha256", secret).update(encoded).digest("base64url");
  return `${encoded}.${sig}`;
}

function verifySessionToken(token: string, secret: string): any | null {
  try {
    if (!token || revokedTokens.has(token)) return null;
    const [encoded, sig] = token.split(".");
    if (!encoded || !sig) return null;
    const expectedSig = crypto.createHmac("sha256", secret).update(encoded).digest("base64url");
    if (sig.length !== expectedSig.length) return null;
    if (!crypto.timingSafeEqual(Buffer.from(sig), Buffer.from(expectedSig))) return null;
    const payload = JSON.parse(Buffer.from(encoded, "base64url").toString("utf8"));
    if (!payload.exp || Date.now() > payload.exp) return null;
    return payload;
  } catch {
    return null;
  }
}

const initialSeedPass = process.env.INITIAL_ADMIN_PASSWORD || "Rashid@2026";

const defaultDb = {
  authSecret: crypto.randomBytes(32).toString("hex"),
  customAdminSlug: "rt-admin",
  ownerProfile: {
    nameBn: "মোঃ রশিদ আহমেদ",
    nameEn: "Md. Rashid Ahmed",
    designationBn: "প্রতিষ্ঠাতা ও স্বত্বাধিকারী",
    designationEn: "Founder & Proprietor",
    companyBn: "রশিদ টাইলস অ্যান্ড ফ্লোরিং সলিউশনস",
    companyEn: "Rashid Tiles & Flooring Solutions",
    phone: OWNER_PHONE_DEFAULT,
    whatsapp: OWNER_WHATSAPP_DEFAULT,
    email: "info@rashidtiles.com",
    address: "অম্বিকাপুর, ফরিদপুর, বাংলাদেশ",
    bioBn: "বহুতল আবাসিক ও বাণিজ্যিক ভবনে সিরামিক টাইলস, মার্বেল ও গ্রানাইট ফিনিশিং কাজে দীর্ঘদিনের অভিজ্ঞতা ও শতভাগ স্বচ্ছ সাবকন্ট্রাক্ট সেবা। আমাদের কাজ ও সততাই আমাদের একমাত্র ভরসা।",
    bioEn: "Trusted multi-storey tile, marble, and granite finishing subcontractor in Faridpur, Bangladesh. Our workmanship and integrity are our sole foundation.",
    photoUrl: DEFAULT_OWNER_PHOTO,
    profileSlug: "rashid",
  },
  users: [
    { id: "u1", name: "Rashid Ahmed", email: "owner@rashidtiles.com", role: "Owner", phone: OWNER_PHONE_DEFAULT, active: true, passwordHash: hashPassword(initialSeedPass) },
    { id: "u2", name: "Aminul Islam", email: "manager@rashidtiles.com", role: "Manager", phone: "+8801722334455", active: true, passwordHash: hashPassword(initialSeedPass) },
    { id: "u3", name: "Rafiqul Hossain", email: "accountant@rashidtiles.com", role: "Accountant", phone: "+8801733445566", active: true, passwordHash: hashPassword(initialSeedPass) },
    { id: "u4", name: "Jahangir Alam", email: "supervisor@rashidtiles.com", role: "Project Supervisor", phone: "+8801744556677", active: true, passwordHash: hashPassword(initialSeedPass) },
    { id: "u5", name: "Kamal Hossain", email: "employee@rashidtiles.com", role: "Permanent Employee", phone: "+8801755667788", active: true, passwordHash: hashPassword(initialSeedPass) },
  ],
  employees: [
    { id: "EMP-101", name: "Kamal Hossain", phone: "+8801755667788", address: "Ambikapur, Faridpur", category: "Skilled Tile Worker", designation: "Master Tile Setter", salaryType: "Monthly", salaryAmount: 25000, assignedProject: "PRJ-001", status: "Active", joiningDate: "2024-01-15" },
    { id: "EMP-102", name: "Belal Sheikh", phone: "+8801766778899", address: "Goalchamand, Faridpur", category: "Skilled Tile Worker", designation: "Marble Specialist", salaryType: "Daily", salaryAmount: 850, assignedProject: "PRJ-001", status: "Active", joiningDate: "2024-02-10" },
    { id: "EMP-103", name: "Faruk Ahmed", phone: "+8801777889900", address: "Alipur, Faridpur", category: "Supervisor", designation: "Site Supervisor", salaryType: "Monthly", salaryAmount: 30000, assignedProject: "PRJ-002", status: "Active", joiningDate: "2023-11-01" },
    { id: "EMP-104", name: "Jamal Mia", phone: "+8801788990011", address: "Jhilortuli, Faridpur", category: "Helper", designation: "Tile Helper", salaryType: "Daily", salaryAmount: 550, assignedProject: "PRJ-002", status: "Active", joiningDate: "2024-03-01" },
  ],
  projects: [
    {
      id: "PRJ-001",
      name: "রশিদ গ্র্যান্ড টাওয়ার (Rashid Grand Tower)",
      clientName: "Dr. Nazmul Hasan",
      clientPhone: "+8801811223344",
      address: "Haziganj, Faridpur",
      floorsCount: 6,
      contractedArea: 18000,
      startDate: "2024-01-10",
      expectedEndDate: "2025-06-30",
      contractAmount: 4500000,
      manager: "Aminul Islam",
      supervisor: "Jahangir Alam",
      status: "In Progress",
      floors: [
        { floorNum: 1, area: 3000, tilesStatus: "Completed", marbleStatus: "Completed", graniteStatus: "In Progress", completedArea: 2800 },
        { floorNum: 2, area: 3000, tilesStatus: "Completed", marbleStatus: "In Progress", graniteStatus: "Pending", completedArea: 2200 },
        { floorNum: 3, area: 3000, tilesStatus: "In Progress", marbleStatus: "Pending", graniteStatus: "Pending", completedArea: 1500 },
        { floorNum: 4, area: 3000, tilesStatus: "Pending", marbleStatus: "Pending", graniteStatus: "Pending", completedArea: 0 },
        { floorNum: 5, area: 3000, tilesStatus: "Pending", marbleStatus: "Pending", graniteStatus: "Pending", completedArea: 0 },
        { floorNum: 6, area: 3000, tilesStatus: "Pending", marbleStatus: "Pending", graniteStatus: "Pending", completedArea: 0 }
      ]
    },
    {
      id: "PRJ-002",
      name: "ফরিদপুর ট্রেড সেন্টার (Faridpur Trade Center)",
      clientName: "Alhaj Mofizur Rahman",
      clientPhone: "+8801911223344",
      address: "Station Road, Faridpur",
      floorsCount: 4,
      contractedArea: 12000,
      startDate: "2024-03-01",
      expectedEndDate: "2025-02-28",
      contractAmount: 3200000,
      manager: "Aminul Islam",
      supervisor: "Faruk Ahmed",
      status: "In Progress",
      floors: [
        { floorNum: 1, area: 3000, tilesStatus: "Completed", marbleStatus: "Completed", graniteStatus: "Completed", completedArea: 3000 },
        { floorNum: 2, area: 3000, tilesStatus: "Completed", marbleStatus: "In Progress", graniteStatus: "Pending", completedArea: 2500 },
        { floorNum: 3, area: 3000, tilesStatus: "In Progress", marbleStatus: "Pending", graniteStatus: "Pending", completedArea: 1000 },
        { floorNum: 4, area: 3000, tilesStatus: "Pending", marbleStatus: "Pending", graniteStatus: "Pending", completedArea: 0 }
      ]
    },
    {
      id: "PRJ-003",
      name: "অম্বিকাপুর লাক্সারি ভিলা (Ambikapur Luxury Villa)",
      clientName: "Barrister Anisur Rahman",
      clientPhone: "+8801611223344",
      address: "Ambikapur, Faridpur",
      floorsCount: 2,
      contractedArea: 5000,
      startDate: "2024-05-10",
      expectedEndDate: "2024-11-30",
      contractAmount: 1500000,
      manager: "Aminul Islam",
      supervisor: "Jahangir Alam",
      status: "Completed",
      floors: [
        { floorNum: 1, area: 2500, tilesStatus: "Completed", marbleStatus: "Completed", graniteStatus: "Completed", completedArea: 2500 },
        { floorNum: 2, area: 2500, tilesStatus: "Completed", marbleStatus: "Completed", graniteStatus: "Completed", completedArea: 2500 }
      ]
    }
  ],
  attendance: [
    { id: "ATT-1", date: "2026-12-09", employeeId: "EMP-101", employeeName: "Kamal Hossain", projectId: "PRJ-001", status: "Present", supervisor: "Jahangir Alam" },
    { id: "ATT-2", date: "2026-12-09", employeeId: "EMP-102", employeeName: "Belal Sheikh", projectId: "PRJ-001", status: "Present", supervisor: "Jahangir Alam" },
    { id: "ATT-3", date: "2026-12-09", employeeId: "EMP-103", employeeName: "Faruk Ahmed", projectId: "PRJ-002", status: "Present", supervisor: "Faruk Ahmed" },
    { id: "ATT-4", date: "2026-12-09", employeeId: "EMP-104", employeeName: "Jamal Mia", projectId: "PRJ-002", status: "Present", supervisor: "Faruk Ahmed" }
  ],
  payroll: [
    { id: "PAY-1", month: "November 2026", employeeId: "EMP-101", employeeName: "Kamal Hossain", baseSalary: 25000, bonus: 2000, deductions: 500, netSalary: 26500, status: "Approved", paidDate: "2025-12-01" },
    { id: "PAY-2", month: "November 2026", employeeId: "EMP-102", employeeName: "Belal Sheikh", baseSalary: 22000, bonus: 1500, deductions: 0, netSalary: 23500, status: "Approved", paidDate: "2025-12-01" },
    { id: "PAY-3", month: "December 2026", employeeId: "EMP-101", employeeName: "Kamal Hossain", baseSalary: 25000, bonus: 0, deductions: 0, netSalary: 25000, status: "Pending", paidDate: "" }
  ],
  dailyReports: [
    { id: "REP-1", date: "2026-12-09", projectId: "PRJ-001", floorNum: 3, workersCount: 12, workingHours: 8, completedSqFt: 350, materialsUsed: "600x600 Premium Porcelain Tiles, White Cement, Adhesive", progressNotes: "Floor 3 living room and bed rooms tiles installation progressing well.", expenses: 2500, delays: "None", supervisor: "Jahangir Alam", status: "Approved" },
    { id: "REP-2", date: "2026-12-09", projectId: "PRJ-002", floorNum: 2, workersCount: 8, workingHours: 8, completedSqFt: 250, materialsUsed: "Italian Marble slabs, Epoxy grout", progressNotes: "Staircase and lobby marble polishing started.", expenses: 1800, delays: "Material truck arrived slightly late", supervisor: "Faruk Ahmed", status: "Pending" }
  ],
  rates: [
    { category: "Floor Tiles Installation", unit: "Sq. Ft.", rate: 45, materialIncluded: false },
    { category: "Floor Tiles (Material Inclusive)", unit: "Sq. Ft.", rate: 160, materialIncluded: true },
    { category: "Wall Tiles Installation", unit: "Sq. Ft.", rate: 55, materialIncluded: false },
    { category: "Bathroom Tiles Installation", unit: "Sq. Ft.", rate: 60, materialIncluded: false },
    { category: "Kitchen Tiles Installation", unit: "Sq. Ft.", rate: 60, materialIncluded: false },
    { category: "Marble Installation & Polishing", unit: "Sq. Ft.", rate: 120, materialIncluded: false },
    { category: "Granite Installation", unit: "Sq. Ft.", rate: 140, materialIncluded: false },
    { category: "Staircase Flooring", unit: "Sq. Ft.", rate: 130, materialIncluded: false },
    { category: "Commercial Finishing", unit: "Sq. Ft.", rate: 70, materialIncluded: false }
  ],
  quotations: [
    { id: "QT-001", customerName: "Abdul Karim", phone: "+8801822334455", buildingName: "Karim Commercial Plaza", location: "Puran Bazar, Faridpur", buildingType: "Commercial", floors: 5, category: "Floor Tiles Installation", area: 12000, materials: "Porcelain 800x800", totalAmount: 780000, status: "Approved", date: "2026-12-05" },
    { id: "QT-002", customerName: "Nazma Begum", phone: "+8801922334455", buildingName: "Begum Residency", location: "Jheelpar, Faridpur", buildingType: "Residential", floors: 3, category: "Bathroom & Kitchen Tiles", area: 3500, materials: "Ceramic & Glossy Wall Tiles", totalAmount: 220000, status: "Pending", date: "2026-12-08" }
  ],
  transactions: [
    { id: "TRX-001", date: "2026-12-01", projectId: "PRJ-001", type: "Income", category: "Advance Payment", description: "First milestone payment from Dr. Nazmul", amount: 1000000, method: "Bank Transfer", recordedBy: "Rashid Ahmed", status: "Approved" },
    { id: "TRX-002", date: "2026-12-03", projectId: "PRJ-001", type: "Expense", category: "Material Purchase", description: "Imported tiles purchase from Dhaka", amount: 450000, method: "Cheque", recordedBy: "Rafiqul Hossain", status: "Approved" },
    { id: "TRX-003", date: "2026-12-05", projectId: "PRJ-001", type: "Expense", category: "Worker Payments", description: "Weekly wages for tile setters", amount: 85000, method: "Cash", recordedBy: "Rafiqul Hossain", status: "Approved" },
    { id: "TRX-004", date: "2026-12-06", projectId: "PRJ-002", type: "Income", category: "Contract Advance", description: "Advance for Trade Center floor finishing", amount: 800000, method: "Bank Transfer", recordedBy: "Rashid Ahmed", status: "Approved" }
  ],
  documents: [
    { id: "DOC-1", title: "Rashid Grand Tower Subcontract Agreement", type: "Contract", projectId: "PRJ-001", uploadDate: "2024-01-05", size: "2.4 MB", uploadedBy: "Rashid Ahmed" },
    { id: "DOC-2", title: "Trade Center Work Order & Blueprint", type: "Work Order", projectId: "PRJ-002", uploadDate: "2024-02-20", size: "4.1 MB", uploadedBy: "Aminul Islam" }
  ],
  auditLogs: [
    { id: "AUD-1", timestamp: "2026-12-09 10:30:00", user: "Rashid Ahmed", role: "Owner", action: "Approved Payroll for November 2026", details: "Approved Tk. 50,000 disbursement" },
    { id: "AUD-2", timestamp: "2026-12-08 14:15:00", user: "Aminul Islam", role: "Manager", action: "Added Quotation", details: "Created quotation QT-002 for Begum Residency" }
  ],
  notifications: [
    { id: "NOT-1", title: "New Quotation Request", message: "Nazma Begum requested a quotation for Begum Residency (3,500 sq ft).", date: "2026-12-08", read: false },
    { id: "NOT-2", title: "Salary Payment Pending", message: "December 2026 worker payroll is pending owner approval.", date: "2026-12-09", read: false }
  ],
  shortLinks: [
    { slug: "rgt-progress", target: "/p/PRJ-001", label: "Rashid Grand Tower Live Progress", createdAt: "2026-12-09" },
    { slug: "karim-quote", target: "/q/QT-001", label: "Karim Plaza Official Quote", createdAt: "2026-12-05" },
    { slug: "owner-card", target: "/rashid", label: "Md. Rashid Ahmed Digital Card", createdAt: "2026-12-10" }
  ]
};

function getDb() {
  try {
    if (fs.existsSync(DB_PATH)) {
      const raw = fs.readFileSync(DB_PATH, "utf-8");
      const parsed = JSON.parse(raw);
      let modified = false;
      if (!parsed.authSecret) {
        parsed.authSecret = crypto.randomBytes(32).toString("hex");
        modified = true;
      }
      if (!parsed.customAdminSlug) {
        parsed.customAdminSlug = "rt-admin";
        modified = true;
      }
      if (!parsed.ownerProfile) {
        parsed.ownerProfile = defaultDb.ownerProfile;
        modified = true;
      } else {
        if (!parsed.ownerProfile.photoUrl) {
          parsed.ownerProfile.photoUrl = DEFAULT_OWNER_PHOTO;
          modified = true;
        }
        if (parsed.ownerProfile.phone === "+8801711223344") {
          parsed.ownerProfile.phone = OWNER_PHONE_DEFAULT;
          parsed.ownerProfile.whatsapp = OWNER_WHATSAPP_DEFAULT;
          modified = true;
        }
      }
      if (!parsed.shortLinks) {
        parsed.shortLinks = defaultDb.shortLinks;
        modified = true;
      }
      if (Array.isArray(parsed.users)) {
        for (const u of parsed.users) {
          if (!u.passwordHash) {
            u.passwordHash = hashPassword(initialSeedPass);
            modified = true;
          }
          if (u.id === "u1" && u.phone === "+8801711223344") {
            u.phone = OWNER_PHONE_DEFAULT;
            modified = true;
          }
        }
      }
      if (modified) saveDb(parsed);
      return parsed;
    }
  } catch (e) {
    console.error("Error reading database:", e);
  }
  saveDb(defaultDb);
  return defaultDb;
}

function saveDb(data: any) {
  try {
    fs.writeFileSync(DB_PATH, JSON.stringify(data, null, 2), "utf-8");
  } catch (e) {
    console.error("Error saving database:", e);
  }
}

function getSecret(db: any): string {
  return runtimeAuthSecret || db.authSecret;
}

function requireAuth(req: express.Request, res: express.Response, next: express.NextFunction) {
  const authHeader = req.headers.authorization || "";
  const token = authHeader.startsWith("Bearer ") ? authHeader.slice(7) : "";
  const db = getDb();
  const payload = verifySessionToken(token, getSecret(db));
  if (!payload) {
    return res.status(401).json({ error: "Unauthorized. Please log in." });
  }
  const user = db.users.find((u: any) => u.id === payload.uid && u.active !== false);
  if (!user) {
    return res.status(401).json({ error: "Account inactive or not found." });
  }
  (req as any).authUser = user;
  (req as any).authToken = token;
  next();
}

function sanitizeUsersForClient(users: any[]) {
  return users.map(({ passwordHash: _pw, ...rest }) => rest);
}

// ==========================================
// STANDALONE HTML OWNER PROFILE (/owner.html & /rashid.html)
// ==========================================
async function renderStandaloneOwnerHtml(req: express.Request, res: express.Response) {
  const db = getDb();
  const owner = db.ownerProfile || defaultDb.ownerProfile;
  const proto = req.headers["x-forwarded-proto"] || req.protocol || "https";
  const host = req.headers["x-forwarded-host"] || req.headers.host || "localhost:3000";
  const profileUrl = `${proto}://${host}/${owner.profileSlug || "rashid"}`;
  const qrSvg = await QRCode.toString(profileUrl, {
    type: "svg",
    margin: 1,
    color: { dark: "#091426", light: "#FFFFFF" },
  });

  const escapeHtml = (str: string) =>
    String(str || "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");

  const avatarHtml = owner.photoUrl
    ? `<img src="${escapeHtml(owner.photoUrl)}" alt="${escapeHtml(owner.nameEn)}" class="avatar-img" />`
    : `<div class="avatar-placeholder">
         <svg width="44" height="44" viewBox="0 0 24 24" fill="none" stroke="#D9B66F" stroke-width="1.6"><path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2"/><circle cx="12" cy="7" r="4"/></svg>
         <span>ছবি যুক্ত হবে</span>
       </div>`;

  const html = `<!doctype html>
<html lang="bn">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>${escapeHtml(owner.nameBn)} — ${escapeHtml(owner.companyBn)}</title>
  <link rel="icon" type="image/png" href="/assets/aistudio/a_clean_modern_glossy_corporate_logo_branding_im_0bb95c00.png" />
  <link href="https://fonts.googleapis.com/css2?family=Hind+Siliguri:wght@400;600;700&display=swap" rel="stylesheet" />
  <style>
    * { box-sizing: border-box; margin: 0; padding: 0; }
    body {
      font-family: 'Hind Siliguri', sans-serif;
      min-height: 100vh;
      color: #F5F0E9;
      background:
        radial-gradient(ellipse 75% 55% at 15% 15%, rgba(16, 43, 78, 0.78), transparent 65%),
        radial-gradient(ellipse 65% 55% at 88% 20%, rgba(82, 21, 38, 0.58), transparent 60%),
        #080C16;
      display: flex;
      align-items: center;
      justify-content: center;
      padding: 24px 16px;
      position: relative;
      overflow-x: hidden;
    }
    .watermark {
      position: fixed; inset: 0; display: flex; align-items: center; justify-content: center;
      pointer-events: none; z-index: 0; opacity: 0.1;
    }
    .watermark img { width: 520px; max-width: 85vw; object-fit: contain; }
    .card {
      position: relative; z-index: 1;
      max-width: 460px; width: 100%;
      background: linear-gradient(145deg, rgba(16, 34, 62, 0.92), rgba(53, 13, 25, 0.65));
      border: 1px solid rgba(217, 182, 111, 0.4);
      border-radius: 18px;
      padding: 28px;
      box-shadow: 0 24px 60px rgba(0, 0, 0, 0.55);
      backdrop-filter: blur(12px);
    }
    .brand-row {
      display: flex; align-items: center; gap: 12px;
      border-bottom: 1px solid rgba(255,255,255,0.1);
      padding-bottom: 16px; margin-bottom: 20px;
    }
    .brand-logo { width: 46px; height: 46px; object-fit: contain; border-radius: 8px; border: 1px solid rgba(217,182,111,0.5); }
    .brand-title { font-size: 15px; font-weight: 700; color: #F5F0E9; }
    .brand-sub { font-size: 12px; color: #D9B66F; }
    .profile-head { display: flex; align-items: center; gap: 16px; margin-bottom: 16px; }
    .avatar-img, .avatar-placeholder {
      width: 96px; height: 96px; border-radius: 16px;
      border: 2px solid #C49336; flex-shrink: 0; object-fit: cover; object-position: top;
      background: #0B1424; display: flex; flex-direction: column; align-items: center; justify-content: center;
      font-size: 10px; color: #D9B66F; gap: 4px;
    }
    .owner-name { font-size: 22px; font-weight: 700; color: #FFFFFF; }
    .owner-role { font-size: 13px; color: #D9B66F; font-weight: 600; margin-top: 2px; }
    .bio { font-size: 13px; line-height: 1.65; color: #CBD5E1; margin-bottom: 18px; }
    .info-list { display: grid; gap: 10px; margin-bottom: 20px; font-size: 13px; }
    .info-item {
      background: rgba(9, 14, 26, 0.72); border: 1px solid rgba(255,255,255,0.08);
      padding: 10px 14px; border-radius: 10px; display: flex; justify-content: space-between;
    }
    .info-item span:first-child { color: #94A3B8; }
    .info-item a { color: #D9B66F; text-decoration: none; font-weight: 600; }
    .qr-box {
      background: #FFFFFF; border-radius: 14px; padding: 14px; width: 170px; height: 170px;
      margin: 0 auto 10px; display: flex; align-items: center; justify-content: center;
      border: 3px solid #C49336;
    }
    .qr-box svg { width: 100%; height: 100%; }
    .qr-caption { text-align: center; font-size: 12px; color: #D9B66F; margin-bottom: 18px; }
    .actions { display: grid; grid-template-columns: 1fr 1fr; gap: 10px; }
    .btn {
      text-align: center; padding: 11px 12px; border-radius: 10px; font-size: 13px; font-weight: 700;
      text-decoration: none; display: block;
    }
    .btn-gold { background: #C49336; color: #090E1A; }
    .btn-green { background: #047857; color: #FFFFFF; }
    .btn-outline { grid-column: span 2; background: rgba(255,255,255,0.06); color: #F5F0E9; border: 1px solid rgba(217,182,111,0.3); }
  </style>
</head>
<body>
  <div class="watermark"><img src="/assets/aistudio/a_clean_modern_glossy_corporate_logo_branding_im_0bb95c00.png" alt="" /></div>
  <div class="card">
    <div class="brand-row">
      <img src="/assets/aistudio/a_clean_modern_glossy_corporate_logo_branding_im_0bb95c00.png" alt="Logo" class="brand-logo" />
      <div>
        <div class="brand-title">${escapeHtml(owner.companyBn)}</div>
        <div class="brand-sub">ডিজাইন • নির্মাণ • স্থায়িত্ব</div>
      </div>
    </div>
    <div class="profile-head">
      ${avatarHtml}
      <div>
        <div class="owner-name">${escapeHtml(owner.nameBn)}</div>
        <div class="owner-role">${escapeHtml(owner.designationBn)}</div>
      </div>
    </div>
    <p class="bio">${escapeHtml(owner.bioBn)}</p>
    <div class="info-list">
      <div class="info-item"><span>মোবাইল:</span><a href="tel:${escapeHtml(owner.phone)}">${escapeHtml(owner.phone)}</a></div>
      <div class="info-item"><span>ইমেল:</span><a href="mailto:${escapeHtml(owner.email)}">${escapeHtml(owner.email)}</a></div>
      <div class="info-item"><span>ঠিকানা:</span><span>${escapeHtml(owner.address)}</span></div>
    </div>
    <div class="qr-box">${qrSvg}</div>
    <div class="qr-caption">স্ক্যান করে সরাসরি প্রোফাইল ও যোগাযোগ সংরক্ষণ করুন</div>
    <div class="actions">
      <a class="btn btn-gold" href="tel:${escapeHtml(owner.phone)}">কল করুন</a>
      <a class="btn btn-green" href="https://wa.me/${escapeHtml(owner.whatsapp)}" target="_blank">হোয়াটসঅ্যাপ</a>
      <a class="btn btn-outline" href="/">মূল ওয়েবসাইট ভিজিট করুন</a>
    </div>
  </div>
</body>
</html>`;

  res.setHeader("Content-Type", "text/html; charset=utf-8");
  res.send(html);
}

app.get(["/owner.html", "/rashid.html"], renderStandaloneOwnerHtml);

app.get("/api/health", (_req, res) => {
  res.json({ ok: true, service: "rashid-tiles-platform", timestamp: new Date().toISOString() });
});

app.get("/robots.txt", (req, res) => {
  const proto = req.headers["x-forwarded-proto"] || req.protocol || "https";
  const host = req.headers["x-forwarded-host"] || req.headers.host || "localhost:3000";
  const baseUrl = process.env.APP_URL && process.env.APP_URL !== "MY_APP_URL" ? process.env.APP_URL.replace(/\/+$/, "") : `${proto}://${host}`;
  res.type("text/plain").send(
`User-agent: *
Allow: /
Allow: /services
Allow: /projects
Allow: /quote
Allow: /contact
Allow: /rashid
Allow: /owner.html
Disallow: /rt-admin
Disallow: /erp
Disallow: /admin
Disallow: /api/

Sitemap: ${baseUrl}/sitemap.xml
`
  );
});

app.get("/sitemap.xml", (req, res) => {
  const proto = req.headers["x-forwarded-proto"] || req.protocol || "https";
  const host = req.headers["x-forwarded-host"] || req.headers.host || "localhost:3000";
  const baseUrl = process.env.APP_URL && process.env.APP_URL !== "MY_APP_URL" ? process.env.APP_URL.replace(/\/+$/, "") : `${proto}://${host}`;
  const today = new Date().toISOString().split("T")[0];
  const urls = ["/", "/services", "/projects", "/quote", "/contact", "/rashid", "/owner.html"];
  const xml = `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
${urls
  .map(
    (u) => `  <url>
    <loc>${baseUrl}${u}</loc>
    <lastmod>${today}</lastmod>
    <changefreq>weekly</changefreq>
    <priority>${u === "/" ? "1.0" : "0.8"}</priority>
  </url>`
  )
  .join("\n")}
</urlset>`;
  res.type("application/xml").send(xml);
});

app.get(/^\/google([a-zA-Z0-9]+)\.html$/, (req, res, next) => {
  const expectedToken = (process.env.GOOGLE_SITE_VERIFICATION_FILE || "").trim();
  if (expectedToken && `google${req.params[0]}.html` === expectedToken) {
    return res.type("text/html").send(`google-site-verification: ${expectedToken}`);
  }
  next();
});

// ==========================================
// PUBLIC ENDPOINTS (NO CONFIDENTIAL DATA)
// ==========================================
app.get("/api/public", (req, res) => {
  const db = getDb();
  const publicProjects = (db.projects || []).map((p: any) => ({
    id: p.id,
    name: p.name,
    address: p.address,
    floorsCount: p.floorsCount,
    contractedArea: p.contractedArea,
    status: p.status,
    floors: (p.floors || []).map((f: any) => ({
      floorNum: f.floorNum,
      area: f.area,
      tilesStatus: f.tilesStatus,
      marbleStatus: f.marbleStatus,
      graniteStatus: f.graniteStatus,
      completedArea: f.completedArea,
    })),
  }));
  res.json({
    projects: publicProjects,
    rates: db.rates || [],
    shortLinks: db.shortLinks || [],
    ownerProfile: db.ownerProfile || defaultDb.ownerProfile,
  });
});

app.get("/api/public/quote/:id", (req, res) => {
  const db = getDb();
  const q = (db.quotations || []).find((item: any) => item.id.toLowerCase() === req.params.id.toLowerCase());
  if (!q) return res.status(404).json({ error: "Quotation not found" });
  res.json({
    id: q.id,
    customerName: q.customerName,
    buildingName: q.buildingName,
    location: q.location,
    buildingType: q.buildingType,
    floors: q.floors,
    category: q.category,
    area: q.area,
    materials: q.materials,
    totalAmount: q.totalAmount,
    status: q.status,
    date: q.date,
  });
});

app.get("/api/public/project/:id", (req, res) => {
  const db = getDb();
  const p = (db.projects || []).find((item: any) => item.id.toLowerCase() === req.params.id.toLowerCase());
  if (!p) return res.status(404).json({ error: "Project not found" });
  res.json({
    id: p.id,
    name: p.name,
    address: p.address,
    floorsCount: p.floorsCount,
    contractedArea: p.contractedArea,
    status: p.status,
    floors: p.floors || [],
  });
});

app.post("/api/quotations", (req, res) => {
  const db = getDb();
  const { customerName, phone, buildingName, location, buildingType, floors, category, area, materials, requirements } = req.body || {};
  if (!customerName || !phone) {
    return res.status(400).json({ error: "Customer name and phone are required." });
  }
  const matchedRate = (db.rates || []).find((r: any) => r.category.toLowerCase().includes((category || "").toLowerCase().split(" ")[0]));
  const unitRate = matchedRate ? matchedRate.rate : 120;
  const newQuot = {
    id: `QT-${String((db.quotations?.length || 0) + 1).padStart(3, "0")}`,
    customerName: String(customerName).trim(),
    phone: String(phone).trim(),
    buildingName: String(buildingName || "New Building Project").trim(),
    location: String(location || "Ambikapur, Faridpur").trim(),
    buildingType: String(buildingType || "Residential"),
    floors: Number(floors) || 1,
    category: String(category || "Floor Tiles Installation"),
    area: Number(area) || 1000,
    materials: String(materials || "Porcelain 600x600"),
    requirements: String(requirements || "").trim(),
    totalAmount: (Number(area) || 1000) * unitRate,
    status: "Pending",
    date: new Date().toISOString().split("T")[0],
  };

  db.quotations = [newQuot, ...(db.quotations || [])];
  db.notifications = [
    {
      id: `NOT-${Date.now()}`,
      title: "New Quotation Request",
      message: `${newQuot.customerName} requested quotation for ${newQuot.buildingName} (${newQuot.area} sq ft).`,
      date: newQuot.date,
      read: false,
    },
    ...(db.notifications || []),
  ];
  saveDb(db);
  res.status(201).json({ success: true, id: newQuot.id, estimatedAmount: newQuot.totalAmount });
});

// ==========================================
// SERVER-SIDE AUTHENTICATION ENDPOINTS
// ==========================================
app.post("/api/auth/login", (req, res) => {
  const ip = req.ip || "unknown";
  const now = Date.now();
  const rec = loginAttempts.get(ip);
  if (rec && now < rec.resetAt && rec.count >= 10) {
    return res.status(429).json({ error: "অনেকবার ভুল চেষ্টা হয়েছে। ১৫ মিনিট পর আবার চেষ্টা করুন।" });
  }

  const { identifier, email, password } = req.body || {};
  const loginId = String(identifier || email || "").trim();
  if (!loginId || !password) {
    return res.status(400).json({ error: "মোবাইল নম্বর এবং পাসওয়ার্ড প্রয়োজন।" });
  }

  const db = getDb();
  const normInputPhone = normalizePhone(loginId);
  const user = (db.users || []).find((u: any) => {
    if (u.email && u.email.toLowerCase() === loginId.toLowerCase()) return true;
    if (normInputPhone.length >= 10 && normalizePhone(u.phone || "") === normInputPhone) return true;
    return false;
  });
  if (!user || !user.active || !verifyPassword(String(password), user.passwordHash)) {
    const currentCount = rec && now < rec.resetAt ? rec.count + 1 : 1;
    loginAttempts.set(ip, { count: currentCount, resetAt: now + 15 * 60 * 1000 });
    return res.status(401).json({ error: "ভুল মোবাইল নম্বর অথবা পাসওয়ার্ড!" });
  }

  loginAttempts.delete(ip);
  const token = createSessionToken(user, getSecret(db));
  db.auditLogs = [
    {
      id: `AUD-${Date.now()}`,
      timestamp: new Date().toISOString().replace("T", " ").slice(0, 19),
      user: user.name,
      role: user.role,
      action: "Admin ERP Login",
      details: "Authenticated session created",
    },
    ...(db.auditLogs || []).slice(0, 99),
  ];
  saveDb(db);

  const { passwordHash: _pw, ...safeUser } = user;
  res.json({ token, user: safeUser });
});

app.get("/api/auth/me", requireAuth, (req, res) => {
  const { passwordHash: _pw, ...safeUser } = (req as any).authUser;
  res.json({ user: safeUser });
});

app.post("/api/auth/logout", requireAuth, (req, res) => {
  revokedTokens.add((req as any).authToken);
  res.json({ success: true });
});

// Check if a path is the Owner's customized private admin slug (no sensitive data returned!)
app.get("/api/check-admin-route", (req, res) => {
  const slug = String(req.query.slug || "").replace(/^\/+|\/+$/g, "").toLowerCase();
  const db = getDb();
  const configured = (db.customAdminSlug || "rt-admin").toLowerCase();
  res.json({ isPrivateRoute: slug === "erp" || slug === "admin" || slug === "rt-admin" || slug === configured });
});

// ==========================================
// PROTECTED ADMIN ERP ENDPOINTS
// ==========================================
app.get("/api/admin/db", requireAuth, (req, res) => {
  const db = getDb();
  const role = (req as any).authUser.role;
  const canSeeFinance = ["Owner", "Manager", "Accountant"].includes(role);
  const canSeeOwnerLogs = role === "Owner";

  res.json({
    users: canSeeOwnerLogs ? sanitizeUsersForClient(db.users || []) : [],
    employees: db.employees || [],
    projects: db.projects || [],
    attendance: db.attendance || [],
    payroll: canSeeFinance ? (db.payroll || []) : [],
    dailyReports: db.dailyReports || [],
    rates: db.rates || [],
    quotations: db.quotations || [],
    transactions: canSeeFinance ? (db.transactions || []) : [],
    documents: db.documents || [],
    auditLogs: canSeeOwnerLogs ? (db.auditLogs || []) : [],
    notifications: db.notifications || [],
    shortLinks: db.shortLinks || [],
    ownerProfile: db.ownerProfile || defaultDb.ownerProfile,
    customAdminSlug: db.customAdminSlug || "rt-admin",
  });
});

app.post("/api/admin/owner-profile", requireAuth, (req, res) => {
  const user = (req as any).authUser;
  if (!["Owner", "Manager"].includes(user.role)) {
    return res.status(403).json({ error: "Permission denied" });
  }
  const db = getDb();
  const { nameBn, designationBn, phone, email, bioBn, photoUrl, customAdminSlug } = req.body || {};
  db.ownerProfile = {
    ...(db.ownerProfile || defaultDb.ownerProfile),
    ...(nameBn !== undefined ? { nameBn: String(nameBn) } : {}),
    ...(designationBn !== undefined ? { designationBn: String(designationBn) } : {}),
    ...(phone !== undefined ? { phone: String(phone), whatsapp: String(phone).replace(/[^0-9]/g, "") } : {}),
    ...(email !== undefined ? { email: String(email) } : {}),
    ...(bioBn !== undefined ? { bioBn: String(bioBn) } : {}),
    ...(photoUrl !== undefined ? { photoUrl: String(photoUrl) } : {}),
  };
  if (customAdminSlug && user.role === "Owner") {
    const clean = String(customAdminSlug).toLowerCase().replace(/[^a-z0-9-_]/g, "");
    if (clean.length >= 3) {
      db.customAdminSlug = clean;
    }
  }
  db.auditLogs = [
    {
      id: `AUD-${Date.now()}`,
      timestamp: new Date().toISOString().replace("T", " ").slice(0, 19),
      user: user.name,
      role: user.role,
      action: "Updated Owner Profile / Custom URLs",
      details: `Admin slug: /${db.customAdminSlug}`,
    },
    ...(db.auditLogs || []).slice(0, 99),
  ];
  saveDb(db);
  res.json({ success: true, ownerProfile: db.ownerProfile, customAdminSlug: db.customAdminSlug });
});

app.post("/api/admin/short-links", requireAuth, (req, res) => {
  const user = (req as any).authUser;
  if (!["Owner", "Manager"].includes(user.role)) {
    return res.status(403).json({ error: "Permission denied" });
  }
  const { slug, target, label } = req.body || {};
  const cleanSlug = String(slug || "").toLowerCase().replace(/[^a-z0-9-_]/g, "");
  if (!cleanSlug || !target) {
    return res.status(400).json({ error: "Valid slug and target path are required." });
  }
  const db = getDb();
  const filtered = (db.shortLinks || []).filter((s: any) => s.slug !== cleanSlug);
  const entry = {
    slug: cleanSlug,
    target: String(target),
    label: String(label || cleanSlug),
    createdAt: new Date().toISOString().split("T")[0],
  };
  db.shortLinks = [entry, ...filtered];
  db.auditLogs = [
    {
      id: `AUD-${Date.now()}`,
      timestamp: new Date().toISOString().replace("T", " ").slice(0, 19),
      user: user.name,
      role: user.role,
      action: "Created Custom Short URL",
      details: `/s/${cleanSlug} -> ${target}`,
    },
    ...(db.auditLogs || []).slice(0, 99),
  ];
  saveDb(db);
  res.json({ success: true, shortLink: entry });
});

app.post("/api/admin/change-password", requireAuth, (req, res) => {
  const user = (req as any).authUser;
  const { currentPassword, newPassword } = req.body || {};
  if (!currentPassword || !newPassword || String(newPassword).length < 8) {
    return res.status(400).json({ error: "নতুন পাসওয়ার্ড কমপক্ষে ৮ অক্ষরের হতে হবে।" });
  }
  const db = getDb();
  const target = db.users.find((u: any) => u.id === user.id);
  if (!target || !verifyPassword(String(currentPassword), target.passwordHash)) {
    return res.status(401).json({ error: "বর্তমান পাসওয়ার্ড সঠিক নয়।" });
  }
  target.passwordHash = hashPassword(String(newPassword));
  db.auditLogs = [
    {
      id: `AUD-${Date.now()}`,
      timestamp: new Date().toISOString().replace("T", " ").slice(0, 19),
      user: user.name,
      role: user.role,
      action: "Password Changed",
      details: "Updated account password",
    },
    ...(db.auditLogs || []).slice(0, 99),
  ];
  saveDb(db);
  res.json({ success: true });
});

async function generateTextWithFallback(params: {
  contents: any;
  systemInstruction: string;
  tools?: any[];
}) {
  const models = ["gemini-4-hydrogen", "gemini-3.5-flash-lite"];
  let lastError: any = null;
  for (const model of models) {
    try {
      return await ai.models.generateContent({
        model,
        contents: params.contents,
        config: {
          systemInstruction: params.systemInstruction,
          ...(params.tools ? { tools: params.tools } : {}),
        },
      });
    } catch (err: any) {
      lastError = err;
      const msg = String(err?.message || err || "");
      const isTransient = msg.includes("503") || msg.includes("UNAVAILABLE") || msg.includes("429");
      if (!isTransient) throw err;
    }
  }
  throw lastError;
}

app.post("/api/ai-chat", requireAuth, async (req, res) => {
  try {
    if (!process.env.GEMINI_API_KEY) {
      return res.status(503).json({ error: "GEMINI_API_KEY কনফিগার করা হয়নি। Settings > Secrets থেকে API Key যুক্ত করুন।" });
    }
    const { prompt } = req.body;
    const authUser = (req as any).authUser;
    const db = getDb();
    const canSeeFinance = ["Owner", "Manager", "Accountant"].includes(authUser.role);

    const systemInstruction = `You are "Rashid AI Business Assistant", an expert AI assistant for "Rashid Tiles & Flooring Solutions" located in Ambikapur, Faridpur, Bangladesh.
    You help authorized personnel with business management, project progress, expenses, quotations, rates, attendance, and payroll analysis.
    Speak professionally in Bengali (or English if prompted in English). Be precise, courteous, and accurate ONLY using actual database records below. Never invent financial records or approve payments.
    
    Authorized Database Summary for ${authUser.name} (${authUser.role}):
    - Projects: ${JSON.stringify(db.projects)}
    - Employees: ${JSON.stringify(db.employees)}
    - Quotations: ${JSON.stringify(db.quotations)}
    - Daily Work Reports: ${JSON.stringify(db.dailyReports)}
    - Rates: ${JSON.stringify(db.rates)}
    ${canSeeFinance ? `- Financial Transactions: ${JSON.stringify(db.transactions)}\n- Payroll: ${JSON.stringify(db.payroll)}` : "- Financial Records: Restricted for this role"}
    `;

    const response = await generateTextWithFallback({
      contents: prompt,
      systemInstruction,
    });

    db.auditLogs = [
      {
        id: `AUD-${Date.now()}`,
        timestamp: new Date().toISOString().replace("T", " ").slice(0, 19),
        user: authUser.name,
        role: authUser.role,
        action: "AI Business Query",
        details: String(prompt).slice(0, 120),
      },
      ...(db.auditLogs || []).slice(0, 99),
    ];
    saveDb(db);

    res.json({ reply: response.text || "দুঃখিত, এই মুহূর্তে উত্তর তৈরি করা সম্ভব হচ্ছে না।" });
  } catch (error: any) {
    console.error("Gemini API error:", error);
    res.status(500).json({ error: error.message || "AI service error" });
  }
});

// ==========================================
// REAL-TIME BENGALI VOICE AGENT ("রশিদ ভাই" ASSISTANT + FUNCTION CALLING + TTS)
// ==========================================
const voiceAgentTools: FunctionDeclaration[] = [
  {
    name: "navigate_admin_tab",
    description: "Switch the active screen tab in the Admin ERP dashboard so the user sees that section immediately on screen.",
    parameters: {
      type: Type.OBJECT,
      properties: {
        tab: {
          type: Type.STRING,
          description: "Target tab ID: 'overview', 'employees', 'attendance', 'projects', 'reports', 'quotations', 'accounts', 'documents', 'urls', 'owner'",
        },
      },
      required: ["tab"],
    },
  },
  {
    name: "create_daily_report",
    description: "Create and save a new Daily Site Work Report in the ERP database. Only call this AFTER you have projectId (e.g. PRJ-001), floorNum, completedSqFt, and workersCount from the user or context.",
    parameters: {
      type: Type.OBJECT,
      properties: {
        projectId: { type: Type.STRING, description: "Project ID like PRJ-001 or PRJ-002" },
        floorNum: { type: Type.NUMBER, description: "Floor number (e.g., 1, 2, 3)" },
        completedSqFt: { type: Type.NUMBER, description: "Completed work area in square feet" },
        workersCount: { type: Type.NUMBER, description: "Number of masons/workers on site" },
        materialsUsed: { type: Type.STRING, description: "Tiles, marble, cement, adhesive used" },
        progressNotes: { type: Type.STRING, description: "Summary of daily site work progress" },
        expenses: { type: Type.NUMBER, description: "Daily site expenses in BDT (optional, default 0)" },
      },
      required: ["projectId", "floorNum", "completedSqFt", "workersCount", "progressNotes"],
    },
  },
  {
    name: "create_quotation",
    description: "Create a new official client quotation in the ERP database.",
    parameters: {
      type: Type.OBJECT,
      properties: {
        customerName: { type: Type.STRING },
        phone: { type: Type.STRING },
        buildingName: { type: Type.STRING },
        location: { type: Type.STRING },
        category: { type: Type.STRING, description: "e.g., Floor Tiles Installation, Marble Installation, Granite Installation" },
        area: { type: Type.NUMBER, description: "Area in sq ft" },
        materials: { type: Type.STRING },
      },
      required: ["customerName", "buildingName", "category", "area"],
    },
  },
  {
    name: "record_transaction",
    description: "Record an Income or Expense financial transaction in the project ledger (Owner/Manager/Accountant only).",
    parameters: {
      type: Type.OBJECT,
      properties: {
        projectId: { type: Type.STRING, description: "Project ID like PRJ-001" },
        type: { type: Type.STRING, description: "'Income' or 'Expense'" },
        category: { type: Type.STRING, description: "e.g., Advance Payment, Material Purchase, Worker Payments" },
        description: { type: Type.STRING },
        amount: { type: Type.NUMBER, description: "Amount in BDT" },
        method: { type: Type.STRING, description: "Cash, Bank Transfer, bKash, Cheque" },
      },
      required: ["projectId", "type", "category", "description", "amount"],
    },
  },
  {
    name: "mark_attendance",
    description: "Record worker attendance for a project today.",
    parameters: {
      type: Type.OBJECT,
      properties: {
        employeeId: { type: Type.STRING, description: "Employee ID like EMP-101" },
        projectId: { type: Type.STRING, description: "Project ID like PRJ-001" },
        status: { type: Type.STRING, description: "Present, Half-Day, or Absent" },
      },
      required: ["employeeId", "projectId", "status"],
    },
  },
  {
    name: "update_project_floor",
    description: "Update a floor's completed square footage or installation status on a project.",
    parameters: {
      type: Type.OBJECT,
      properties: {
        projectId: { type: Type.STRING },
        floorNum: { type: Type.NUMBER },
        completedArea: { type: Type.NUMBER },
        tilesStatus: { type: Type.STRING, description: "Pending, In Progress, or Completed" },
        marbleStatus: { type: Type.STRING, description: "Pending, In Progress, or Completed" },
        graniteStatus: { type: Type.STRING, description: "Pending, In Progress, or Completed" },
      },
      required: ["projectId", "floorNum"],
    },
  },
  {
    name: "export_pdf_report",
    description: "Open and prepare a branded PDF export sheet on screen for any ERP section or custom summary.",
    parameters: {
      type: Type.OBJECT,
      properties: {
        section: {
          type: Type.STRING,
          description: "Section to export: 'overview', 'projects', 'reports', 'quotations', 'accounts', 'employees', 'attendance', or 'custom'",
        },
        title: { type: Type.STRING, description: "Report title in Bengali or English" },
        summaryNote: { type: Type.STRING, description: "Optional executive note or custom voice-dictated report summary" },
      },
      required: ["section"],
    },
  },
];

app.post("/api/voice-agent", requireAuth, async (req, res) => {
  try {
    if (!process.env.GEMINI_API_KEY) {
      return res.status(503).json({ error: "GEMINI_API_KEY কনফিগার করা হয়নি।" });
    }
    const { message, history = [], activeTab = "overview" } = req.body || {};
    if (!message || !String(message).trim()) {
      return res.status(400).json({ error: "বার্তা খালি হতে পারবে না।" });
    }

    const authUser = (req as any).authUser;
    const db = getDb();
    const canSeeFinance = ["Owner", "Manager", "Accountant"].includes(authUser.role);
    const today = new Date().toISOString().split("T")[0];

    const systemInstruction = `You are the Real-Time Bengali Voice Assistant ("রশিদ ভাই ভয়েস অ্যাসিস্ট্যান্ট") for Rashid Tiles & Flooring Solutions (রশিদ টাইলস অ্যান্ড ফ্লোরিং সলিউশনস), Ambikapur, Faridpur.
Always address the user warmly, respectfully, and naturally in spoken Bangladeshi Bengali as **"রশিদ ভাই"** (e.g., "জি রশিদ ভাই...", "আসসালামু আলাইকুম রশিদ ভাই...").
Keep responses conversational, clear, concise (2-4 sentences), and suitable for natural speech synthesis (avoid long markdown bullet lists or raw asterisks).

CRITICAL BEHAVIOR RULES:
1. You control the live ERP dashboard using your tools. Whenever Rashid Bhai asks to see a section, switch screen, create a report, record attendance/finance/quotation, update floor progress, or export a PDF, use the appropriate function call immediately!
2. If Rashid Bhai asks to create something (like "আমার একটা রিপোর্ট তৈরি করে দাও") WITHOUT giving key details (like which project, floor, sq ft, or workers), DO NOT guess or create dummy data immediately—ask him naturally in Bengali which project, floor, completed sq ft, and workers count to record! As soon as he answers, call \`create_daily_report\` and confirm.
3. If Rashid Bhai asks to export PDF ("পিডিএফ তৈরি করো / পিডিএফ এক্সপোর্ট করো / প্রিন্ট দাও"), call \`export_pdf_report\`.
4. Current screen tab: "${activeTab}". Today's date: ${today}. Logged-in user: ${authUser.name} (${authUser.role}).

Live Database Context:
- Projects: ${JSON.stringify((db.projects || []).map((p: any) => ({ id: p.id, name: p.name, status: p.status, contractedArea: p.contractedArea, floorsCount: p.floorsCount })))}
- Employees: ${JSON.stringify((db.employees || []).map((e: any) => ({ id: e.id, name: e.name, designation: e.designation, assignedProject: e.assignedProject })))}
- Recent Reports: ${JSON.stringify((db.dailyReports || []).slice(0, 5))}
- Recent Quotations: ${JSON.stringify((db.quotations || []).slice(0, 5))}
${canSeeFinance ? `- Recent Transactions: ${JSON.stringify((db.transactions || []).slice(0, 6))}` : "- Financial Records: Restricted for this role"}`;

    const formattedHistory = (Array.isArray(history) ? history.slice(-8) : []).map((h: any) => ({
      role: h.role === "assistant" ? "model" : "user",
      parts: [{ text: String(h.text || "") }],
    }));

    const contents: any[] = [
      ...formattedHistory,
      { role: "user", parts: [{ text: String(message) }] },
    ];

    let activeTabTarget: string | null = null;
    let pdfExportRequest: { section: string; title?: string; summaryNote?: string } | null = null;
    let dbUpdated = false;
    const actionsExecuted: string[] = [];

    const firstResp = await generateTextWithFallback({
      contents,
      systemInstruction,
      tools: [{ functionDeclarations: voiceAgentTools }],
    });

    const functionCalls = firstResp.functionCalls;
    let replyText = firstResp.text || "";

    if (functionCalls && functionCalls.length > 0) {
      const toolResponses: any[] = [];
      for (const call of functionCalls) {
        const args = (call.args || {}) as any;
        let resultObj: any = { ok: true };

        if (call.name === "navigate_admin_tab") {
          activeTabTarget = String(args.tab || "overview");
          actionsExecuted.push(`Switched screen to ${activeTabTarget}`);
          resultObj = { ok: true, activeTab: activeTabTarget };
        } else if (call.name === "create_daily_report") {
          const newRep = {
            id: `REP-${String((db.dailyReports?.length || 0) + 1)}`,
            date: today,
            projectId: String(args.projectId || "PRJ-001"),
            floorNum: Number(args.floorNum) || 1,
            workersCount: Number(args.workersCount) || 6,
            workingHours: 8,
            completedSqFt: Number(args.completedSqFt) || 200,
            materialsUsed: String(args.materialsUsed || "Tiles, Cement, Adhesive"),
            progressNotes: String(args.progressNotes || "Daily work completed smoothly."),
            expenses: Number(args.expenses) || 0,
            delays: "None",
            supervisor: authUser.name,
            status: "Approved",
          };
          db.dailyReports = [newRep, ...(db.dailyReports || [])];
          dbUpdated = true;
          activeTabTarget = "reports";
          actionsExecuted.push(`Created report ${newRep.id}`);
          resultObj = { ok: true, report: newRep };
        } else if (call.name === "create_quotation") {
          const matchedRate = (db.rates || []).find((r: any) =>
            r.category.toLowerCase().includes(String(args.category || "").toLowerCase().split(" ")[0])
          );
          const rate = matchedRate ? Number(matchedRate.rate) : 120;
          const areaNum = Number(args.area) || 1000;
          const newQuot = {
            id: `QT-${String((db.quotations?.length || 0) + 1).padStart(3, "0")}`,
            customerName: String(args.customerName || "Client"),
            phone: String(args.phone || OWNER_PHONE_DEFAULT),
            buildingName: String(args.buildingName || "Building Project"),
            location: String(args.location || "Faridpur"),
            buildingType: "Residential",
            floors: 1,
            category: String(args.category || "Floor Tiles Installation"),
            area: areaNum,
            materials: String(args.materials || "Porcelain 600x600"),
            requirements: "Created via Voice Assistant",
            totalAmount: areaNum * rate,
            status: "Pending",
            date: today,
          };
          db.quotations = [newQuot, ...(db.quotations || [])];
          dbUpdated = true;
          activeTabTarget = "quotations";
          actionsExecuted.push(`Created quotation ${newQuot.id}`);
          resultObj = { ok: true, quotation: newQuot };
        } else if (call.name === "record_transaction") {
          if (!canSeeFinance) {
            resultObj = { ok: false, error: "Permission denied for financial transactions." };
          } else {
            const trx = {
              id: `TRX-${String((db.transactions?.length || 0) + 1).padStart(3, "0")}`,
              date: today,
              projectId: String(args.projectId || "PRJ-001"),
              type: args.type === "Income" ? "Income" : "Expense",
              category: String(args.category || "General"),
              description: String(args.description || "Recorded via Voice Agent"),
              amount: Math.max(0, Number(args.amount) || 0),
              method: String(args.method || "Cash"),
              recordedBy: authUser.name,
              status: "Approved",
            };
            db.transactions = [trx, ...(db.transactions || [])];
            dbUpdated = true;
            activeTabTarget = "accounts";
            actionsExecuted.push(`Recorded ${trx.type} ${trx.id}`);
            resultObj = { ok: true, transaction: trx };
          }
        } else if (call.name === "mark_attendance") {
          const emp = (db.employees || []).find((e: any) => e.id === args.employeeId) || db.employees?.[0];
          const att = {
            id: `ATT-${Date.now().toString().slice(-4)}`,
            date: today,
            employeeId: emp?.id || String(args.employeeId || "EMP-101"),
            employeeName: emp?.name || "Worker",
            projectId: String(args.projectId || emp?.assignedProject || "PRJ-001"),
            status: String(args.status || "Present"),
            supervisor: authUser.name,
          };
          db.attendance = [att, ...(db.attendance || [])];
          dbUpdated = true;
          activeTabTarget = "attendance";
          actionsExecuted.push(`Marked attendance ${att.employeeName}`);
          resultObj = { ok: true, attendance: att };
        } else if (call.name === "update_project_floor") {
          const proj = (db.projects || []).find((p: any) => p.id.toLowerCase() === String(args.projectId || "").toLowerCase());
          if (!proj) {
            resultObj = { ok: false, error: "Project not found" };
          } else {
            const fl = (proj.floors || []).find((f: any) => Number(f.floorNum) === Number(args.floorNum));
            if (fl) {
              if (args.completedArea !== undefined) fl.completedArea = Number(args.completedArea);
              if (args.tilesStatus) fl.tilesStatus = String(args.tilesStatus);
              if (args.marbleStatus) fl.marbleStatus = String(args.marbleStatus);
              if (args.graniteStatus) fl.graniteStatus = String(args.graniteStatus);
              dbUpdated = true;
              activeTabTarget = "projects";
              actionsExecuted.push(`Updated ${proj.id} Floor ${fl.floorNum}`);
              resultObj = { ok: true, floor: fl };
            } else {
              resultObj = { ok: false, error: "Floor not found" };
            }
          }
        } else if (call.name === "export_pdf_report") {
          pdfExportRequest = {
            section: String(args.section || activeTab || "overview"),
            title: args.title ? String(args.title) : undefined,
            summaryNote: args.summaryNote ? String(args.summaryNote) : undefined,
          };
          actionsExecuted.push(`Opened PDF Export (${pdfExportRequest.section})`);
          resultObj = { ok: true, exportedSection: pdfExportRequest.section };
        }

        toolResponses.push({
          functionResponse: {
            id: call.id,
            name: call.name,
            response: resultObj,
          },
        });
      }

      if (dbUpdated) {
        db.auditLogs = [
          {
            id: `AUD-${Date.now()}`,
            timestamp: new Date().toISOString().replace("T", " ").slice(0, 19),
            user: authUser.name,
            role: authUser.role,
            action: "Voice Agent ERP Action",
            details: actionsExecuted.join(", "),
          },
          ...(db.auditLogs || []).slice(0, 99),
        ];
        saveDb(db);
      }

      const prevContent = firstResp.candidates?.[0]?.content;
      if (prevContent) {
        const secondResp = await generateTextWithFallback({
          contents: [
            ...contents,
            prevContent,
            { role: "user", parts: toolResponses },
          ],
          systemInstruction,
          tools: [{ functionDeclarations: voiceAgentTools }],
        });
        replyText = secondResp.text || replyText || "জি রশিদ ভাই, আপনার নির্দেশ অনুযায়ী কাজ সম্পন্ন হয়েছে।";
      }
    }

    res.json({
      reply: replyText || "জি রশিদ ভাই, বলুন কিভাবে সাহায্য করতে পারি?",
      activeTabTarget,
      pdfExportRequest,
      dbUpdated,
      actionsExecuted,
    });
  } catch (error: any) {
    console.error("Voice Agent error:", error);
    res.status(500).json({ error: error.message || "ভয়েস এজেন্টে সমস্যা হয়েছে।" });
  }
});

app.post("/api/voice-tts", requireAuth, async (req, res) => {
  try {
    if (!process.env.GEMINI_API_KEY) {
      return res.json({ audioBase64: null });
    }
    const { text } = req.body || {};
    const cleanText = String(text || "").trim().slice(0, 800);
    if (!cleanText) return res.json({ audioBase64: null });

    const response = await ttsAi.models.generateContent({
      model: "gemini-3.8-flash-lite-tts",
      contents: [
        {
          role: "user",
          parts: [
            {
              text: cleanText,
              speechMetadata: {
                style: "Warm, respectful, natural Bangladeshi male voice speaking fluent Bengali clearly",
              } as any,
            },
          ],
        },
      ],
      config: {
        responseModalities: ["AUDIO"],
        speechConfig: {
          voiceConfig: {
            prebuiltVoiceConfig: { voiceName: "Charon" },
          },
        },
      },
    });

    const base64Audio = response.candidates?.[0]?.content?.parts?.[0]?.inlineData?.data || null;
    res.json({ audioBase64: base64Audio, mimeType: "audio/wav" });
  } catch (err) {
    console.warn("TTS fallback:", err);
    res.json({ audioBase64: null });
  }
});

app.post("/api/voice-transcribe", requireAuth, async (req, res) => {
  try {
    if (!process.env.GEMINI_API_KEY) {
      return res.status(503).json({ error: "GEMINI_API_KEY কনফিগার করা হয়নি।" });
    }
    const { audioBase64, mimeType = "audio/webm" } = req.body || {};
    if (!audioBase64) return res.status(400).json({ error: "Audio data required" });

    const response = await ai.models.generateContent({
      model: "gemini-3.5-transcribe",
      contents: {
        parts: [
          { inlineData: { mimeType: String(mimeType), data: String(audioBase64) } },
          { text: "Transcribe this Bangladeshi Bengali/English speech accurately into text. Return only the spoken words." },
        ],
      },
    });
    res.json({ text: (response.text || "").trim() });
  } catch (error: any) {
    console.error("Transcription error:", error);
    res.status(500).json({ error: error.message || "Audio transcription failed" });
  }
});

async function startServer() {
  if (process.env.NODE_ENV !== "production") {
    const { createServer: createViteServer } = await import("vite");
    const vite = await createViteServer({
      server: { middlewareMode: true, hmr: false },
      appType: "spa",
    });
    app.use(vite.middlewares);
  } else {
    app.use(express.static(path.resolve(__dirname, "dist"), { maxAge: "1d" }));
    app.get("*", (req, res) => {
      res.sendFile(path.resolve(__dirname, "dist", "index.html"));
    });
  }

  const PORT = Number(process.env.PORT) || 3000;
  app.listen(PORT, "0.0.0.0", () => {
    console.log(`Rashid Tiles ERP server running on port ${PORT}`);
  });
}

startServer();
