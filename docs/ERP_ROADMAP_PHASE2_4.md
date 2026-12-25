# প্রফেশনাল ERP ও `examassist-school-php` তুলনামূলক অডিট ও উন্নয়ন রোডম্যাপ প্ল্যান

> **সর্বশেষ স্থিতি (২৫ ডিসেম্বর ২০২৬):**
> - ✅ **Phase 1 সম্পন্ন (`2eb2461`):** Sibling SMS Deduplication, Scheduled Result Publish (`publishScheduledAt`), ও Exam Routine Auto-Fill Builder (`ExamRoutineAutoFillModal`).
> - ✅ **Phase 3 সম্পন্ন (ZKTeco বাদে ব্যবহারকারীর নির্দেশ অনুযায়ী):** `/student` নিরাপদ শিক্ষার্থী ও অভিভাবক পোর্টাল, `/join` QR দ্রুত নিবন্ধন ও পোস্টার প্রিন্ট (অ্যাডমিন অনুমোদন কিউতে), `/dashboard/exam/combined-result` সমন্বিত বহু-পরীক্ষা ফলাফল স্টুডিও, এবং `/dashboard/exam/attendance-sheets` বিষয়ভিত্তিক A4 ও সকল বিষয়ের Legal পরীক্ষার হাজিরা/স্বাক্ষর শীট।
> - ✅ **মেধাতালিকা ও প্রমোশন সিঙ্ক সম্পন্ন (`9a7b316`)**, **একক-বার `rank-result` (`b315f79`)**, **অটো-সিঙ্ক ফিক্স (`b78725e`)**, **বাংলা সংখ্যা ফন্ট ফিক্স (`28d5e78`)**।
> - ⏸️ **পরবর্তী সেশনের জন্য সংরক্ষিত:** **Phase 2** (`student_enrollments`, `student_id`-ভিত্তিক `marks`, ৩১-পারমিশন RBAC) এবং **Phase 4** (বড় ফাইল রিফ্যাক্টরিং ও পূর্ণ SQL-First ট্রানজিশন)।

## Goal Description

আমাদের বর্তমান **Next.js 16 + Supabase** স্কুল ম্যানেজমেন্ট সিস্টেম ([apps/web](file:///C:/Users/QC/.gemini/antigravity/scratch/school-management-system/apps/web)) কে দুইটি মানদণ্ডের সাথে তুলনা করা হয়েছে:
1. **আপনার নিজের তৈরি PHP স্ক্রিপ্ট:** [examassist-school-php](file:///C:/Users/QC/.gemini/antigravity/scratch/examassist-school-php) (`schema_mysql.sql`, `auth.php`, `admin/pages/*`)
2. **প্রফেশনাল / এন্টারপ্রাইজ স্কুল ERP** (OpenEduCat, Fedena, CloudSchool মানদণ্ড)

উদ্দেশ্য: বাস্তব কোডবেস মেট্রিক্সের ভিত্তিতে সব **আর্কিটেকচারাল, ডেটা-ইনটেগ্রিটি, সিকিউরিটি, ফিচার ও UI/UX সমস্যাগুলো** চিহ্নিত করে একটি বাস্তবায়নযোগ্য **৪-ধাপের (Phase 1–4) প্ল্যান** দেওয়া।

---

## ১. সামগ্রিক স্কোরকার্ড (আমাদের `apps/web` বনাম PHP স্ক্রিপ্ট বনাম এন্টারপ্রাইজ ERP)

| ক্ষেত্র | আমাদের `apps/web` | `examassist-school-php` | প্রফেশনাল ERP | বর্তমান অবস্থা |
| :--- | :--- | :--- | :--- | :--- |
| **মডিউল বিস্তৃতি** (Finance, HR, Payroll, Library, Alumni, Stipend, LMS, Super-Admin) | **৪২+ পেজ / ৪০ টেবিল** | মূলত Exam + Attendance + SMS | পূর্ণাঙ্গ ERP | ✅ **এগিয়ে** |
| **ফলাফল ও মেধাক্রম লজিক** (Unified Merit, `A`/`M` ব্লকার, শ্রেণিভিত্তিক ফেল-সীমা) | **অত্যন্ত শক্তিশালী** | ভালো (Combined Multi-Exam আছে) | মাঝারি | ✅ **এগিয়ে** (শুধু Multi-Exam বাকি) |
| **ডাটাবেস সোর্স অব ট্রুথ** | `localStorage`-ফার্স্ট (**৬৬২ বার**) + ক্লাউড সিঙ্ক | **১০০% SQL-ফার্স্ট** | **১০০% SQL-ফার্স্ট** | 🔴 **বড় দুর্বলতা** |
| **নম্বর সংরক্ষণ (`marks`) কী** | রোল ও শ্রেণি-ভিত্তিক কী (`sms_marks_*`) | **`UNIQUE(exam_id, student_id, subject_id)`** | রিলেশনাল `student_id` কী | 🔴 **গুরুতর ঝুঁকি** |
| **বহুবর্ষীয় সেশন এনরোলমেন্ট** | ফ্ল্যাট `students` + `prev*` ব্যাকআপ | `academic_year_id` যুক্ত | `student_enrollments` টেবিল | 🟠 **মাঝারি ঝুঁকি** |
| **পারমিশন সিস্টেম (RBAC)** | ৪টি বড় রোল (`admin`, `accounts`, `teacher`, `public`) | **৩১টি গ্র্যানুলার পারমিশন (১০ মডিউল)** | গ্র্যানুলার RBAC ম্যাট্রিক্স | 🟠 **উন্নয়ন প্রয়োজন** |
| **শিক্ষার্থী ও অভিভাবক পোর্টাল** | শুধু পাবলিক `/result` | **`/student/` (ID+PIN+QR)** ও **`/join/`** | পূর্ণ Parent/Student পোর্টাল | 🟠 **বড় ফিচার গ্যাপ** |
| **পরীক্ষা অপারেশনস** (রুটিন, কম্বাইন্ড রেজাল্ট, শিডিউলড পাবলিশ, সিট লেবেল) | আংশিক | **পূর্ণাঙ্গভাবে বিদ্যমান** | পূর্ণাঙ্গ | 🟠 **PHP থেকে নেওয়া যাবে** |
| **কোড মেইনটেইনেবিলিটি** | ১৫টি ফাইল **৭৫KB–১৫৭KB** (১,৫০০–৩,৬০০ লাইন) | মডিউলার ছোট PHP ফাইল | ক্লিন মডিউলার আর্কিটেকচার | 🟡 **রিফ্যাক্টর দরকার** |
| **UI কনসিস্টেন্সি (`ui-design`)** | `rank-result` ও `promotion` ক্লিন; বাকিগুলো অসমঞ্জস | ক্লিন ও হালকা UI | ইউনিফর্ম ডিজাইন সিস্টেম | 🟡 **স্ট্যান্ডার্ডাইজেশন দরকার** |

---

## ২. কোডবেস মেট্রিক্স ও চিহ্নিত মূল সমস্যাসমূহ (Evidence-Backed Audit)

### 🔴 P0 — ক্রিটিক্যাল আর্কিটেকচার ও ডেটা-নিরাপত্তা সমস্যা

1. **`localStorage`-নির্ভরতা (৬৬২টি কল!)**
   - অনেক মডিউল এখনো ব্রাউজারের `localStorage`-কে মূল ডাটাবেস মনে করে পরে অ্যাসিঙ্ক্রোনাসভাবে Supabase-এ পাঠায়। এতে ব্রাউজার ক্যাশ ক্লিয়ার করলে, দুইজন শিক্ষক একসাথে কাজ করলে, বা দুর্বল নেটওয়ার্কে **ডেটা কনফ্লিক্ট / হারানোর ঝুঁকি** থাকে।
2. **রোল-ভিত্তিক Marks কী বনাম `student_id`-ভিত্তিক SQL Marks**
   - আপনার [schema_mysql.sql](file:///C:/Users/QC/.gemini/antigravity/scratch/examassist-school-php/database/schema_mysql.sql#L200-L218)-এ `UNIQUE KEY uniq_mark (exam_id, student_id, subject_id)` ব্যবহার করা হয়েছে — যা আন্তর্জাতিক মানদণ্ড।
   - আমাদের `apps/web`-এ এখনো `sms_marks_${examId}_${grade}_${branch}_${group}_${subject}` কী-তে **রোল** দিয়ে নম্বর ম্যাচ হয়। ফলে শিক্ষার্থী প্রমোশন বা রোল পরিবর্তনের পর পুরোনো বছরের মার্কশিট/ট্রান্সক্রিপ্ট ভাঙার ঝুঁকি থাকে।
3. **লিগ্যাসি Firebase কোড ও লোকাল `.env.local` কনফিগ জট**
   - `apps/web/src/services/*.ts`-এ এখনো **৩৭৯টি `firebase|firestore` রেফারেন্স** রয়েছে এবং রুট ফোল্ডারে অব্যবহৃত `firebase.json`, `firestore.rules`, `storage.rules`, `deploy-to-firebase.bat` পড়ে আছে।
   - লোকাল `apps/web/.env.local`-এ এখনো শুধু পুরোনো Firebase কী — Supabase সার্ভার কীগুলো না থাকায় লোকালে `/api/workspace/*` ও `/api/public/result` টেস্ট করা যায় না।
4. **মাল্টি-সেশন `student_enrollments` টেবিল অনুপস্থিত**
   - আমরা প্রমোশনে `session`-সেফ dedupe ও `Staged Batch` যুক্ত করে তাৎক্ষণিক ঝুঁকি বন্ধ করেছি, তবে প্রকৃত ERP-তে **`student_enrollments (student_id, session_year, grade, section, group, roll, status)`** আলাদা টেবিল থাকা উচিত যাতে ২০২৫, ২০২৬, ২০২৭ — সব বছরের পূর্ণ ট্রান্সক্রিপ্ট ও হাজিরা স্থায়ীভাবে আলাদা থাকে।
5. **সত্যিকারের Multi-Tenant আইসোলেশন ঝুঁকি (`school_id`)**
   - সিস্টেমে `super-admin` ও `register-school` থাকলেও অনেক `localStorage` কী ও কোয়েরি এখনো একক ডিফল্ট স্কুল (`SCH-DEFAULT`) ধরে কাজ করে। একাধিক স্কুল চালালে ডেটা মিক্স হওয়ার ঝুঁকি তৈরি হতে পারে।

---

### 🟠 P1 — `examassist-school-php` ও প্রফেশনাল ERP থেকে যে ফিচারগুলো আমাদের নেই

1. **৩১-পারমিশন গ্র্যানুলার RBAC ম্যাট্রিক্স ([auth.php](file:///C:/Users/QC/.gemini/antigravity/scratch/examassist-school-php/config/auth.php#L14-L74))**
   - এখন শুধু ৪টি মোটা রোল আছে। PHP স্ক্রিপ্টের মতো `user_permissions` (যেমন: *শুধু নম্বর এন্ট্রি*, *নম্বর এডিট/ডিলিট*, *অনলাইন ফলাফল প্রকাশ*, *শিক্ষার্থী ডিলিট*, *বাল্ক SMS*, *প্রবেশপত্র প্রিন্ট*) চালু করলে প্রতিটি শিক্ষক/অপারেটরের ক্ষমতা নিখুঁতভাবে নিয়ন্ত্রণ করা যাবে।
2. **অভিভাবক ও শিক্ষার্থী পোর্টাল (`/student`, `/parent`) এবং QR সেল্ফ-রেজিস্ট্রেশন (`/join`)**
   - বর্তমানে শুধু `/result` ও `/admission` আছে। `examassist-school-php`-এর মতো:
     - **`/student/`** (স্টুডেন্ট আইডি + PIN/QR লগইন): হাজিরা, হোমওয়ার্ক, ফি বকেয়া ও অনলাইন পেমেন্ট, পরীক্ষার রুটিন ও সব বছরের রেজাল্ট হিস্ট্রি।
     - **`/join/`** (`reg_qr_key` টগলসহ): ভর্তি বা তথ্য হালনাগাদের জন্য QR কোড স্ক্যান করে সরাসরি ফর্ম সাবমিট।
3. **পরীক্ষা ব্যবস্থাপনার ৬টি শক্তিশালী ফিচার (যা PHP স্ক্রিপ্টে আছে!)**
   - **Auto-Fill Exam Routine Builder** (শুক্র/শনি বাদ দিয়ে স্বয়ংক্রিয় তারিখ পূরণ, অন্য শ্রেণিতে কপি ও A4 প্রিন্ট)
   - **Combined Multi-Exam Result Mode** (যেমন: অর্ধ-বার্ষিক ৪০% + বার্ষিক ৬০% = চূড়ান্ত GPA ও মেধাক্রম)
   - **Scheduled Result Publish (`publish_scheduled_at`)** — নির্দিষ্ট তারিখ/সময়ে অটোমেটিক অনলাইনে ফলাফল প্রকাশ
   - **Desk Seat Labels (12/18/21 per A4)** ও **Subject-wise / Legal Register Attendance Sheets**
   - **Sibling SMS Deduplication** — একই অভিভাবকের ২ জন সন্তান থাকলে ১টি SMS পাঠানো (SMS খরচ ৩০–৪০% কমে!)
   - **`student_exam_meta` অটো-হাজিরা ও মন্তব্য** — প্রকৃত দৈনিক হাজিরা থেকে পরীক্ষার মোট উপস্থিতি ও শ্রেণি শিক্ষকের মন্তব্য সরাসরি অফিশিয়াল মার্কশিটে অটো-বসানো।
4. **বায়োমেট্রিক ডিভাইস (`ZKTeco ADMS`) কন্ট্রোল UI**
   - API এন্ডপয়েন্ট (`/api/biometric/zkteco-push`) থাকলেও PHP স্ক্রিপ্টের মতো `attendance/device` সেটিংস (ডিভাইস সিরিয়াল, `late_cutoff_time`, কাঁচা পাঞ্চ লগ, ম্যানুয়াল রিকনসিলিয়েশন) নেই।
5. **ফি রসিদ নম্বর ও ডাবল-এন্ট্রি অ্যাটমিক সিকোয়েন্স**
   - একাধিক পিসি থেকে একই সময়ে ফি নিলে রসিদ নম্বর ডুপ্লিকেট ঠেকাতে PostgreSQL সিকোয়েন্স/ট্রানজেকশন ব্যবহার জরুরি।

---

### 🟡 P2 — কোড কোয়ালিটি, পারফরম্যান্স ও UI/UX (`ui-design` + `webdesign-review`)

1. **অতি-বৃহৎ "God Files" (মেইনটেইন করা কঠিন ও JS বান্ডেল ভারী করে):**
   - `financeService.ts` — **৩,৬৪৬ লাইন (১৫৭.৪ KB)**
   - `supabaseSyncService.ts` — **৩,০০১ লাইন (১১২.৬ KB)**
   - `app/result/page.tsx` — **২,২৫৫ লাইন (১২৩.৬ KB)**
   - `ClassesClient.tsx` — **২,১১৭ লাইন (১০৯ KB)**
   - `landingPageService.ts` — **২,০৬০ লাইন (৮৯.৩ KB)**
   - `teacherAuthService.ts` — **২,০২০ লাইন (৯০ KB)**
   - `seat-plan/page.tsx` — **১,৯৬৮ লাইন (৯২.৩ KB)**
   - `OfficialMarksheetSheet.tsx` — **১,৮৫৫ লাইন (৮৫.৪ KB)**
   - `promotion/page.tsx` — **১,৭৮৮ লাইন (৮৪.১ KB)**
2. **UI/UX স্ট্যান্ডার্ডাইজেশন (`ui-design`):**
   - `rank-result` ও `promotion`-এ একক `h-14` স্টিকি বার চালু হলেও পুরোনো মডিউলগুলোতে (`finance`, `students`, `exam`, `classes`, `settings`) এখনো একাধিক স্ট্যাকড হেডার, অসমঞ্জস বাটন স্টাইল ও ডুপ্লিকেট KPI কার্ড আছে।
   - `react-hooks/set-state-in-effect` সংক্রান্ত **১২০+ ESLint ওয়ার্নিং** জমে আছে (ক্যাসকেডিং রেন্ডার ও স্লো ফিল্টারিংয়ের কারণ)।
3. **সিস্টেম ব্যাকআপ, প্রিন্ট ফন্ট ও হেলথ মনিটরিং:**
   - স্বয়ংক্রিয় শিডিউলড DB ব্যাকআপ, ডাউনলোডেবল JSON/SQL স্ন্যাপশট ভেরিফিকেশন, এবং ইউনিফায়েড বাংলা/ইংরেজি প্রিন্ট ফন্ট সিস্টেম চূড়ান্তকরণ (মার্কশিট, টেবুলেশন, প্রবেশপত্র, সনদ ও প্রশংসাপত্রে ১০০% একই মানের প্রিন্ট)।

---

## ৩. লক্ষ্য আর্কিটেকচার (বর্তমান → এন্টারপ্রাইজ লক্ষ্য)

```mermaid
flowchart LR
    subgraph Now["বর্তমান অবস্থা (Hybrid)"]
        UI1["Next.js UI (662 localStorage calls)"] --> LS["Browser localStorage (অস্থায়ী ঝুঁকি)"]
        LS -.->|"Async mirror"| SB1["Supabase (40 tables, roll-keyed marks)"]
    end

    subgraph Target["এন্টারপ্রাইজ লক্ষ্য (SQL-First)"]
        UI2["Unified Next.js UI + Portals (/student, /join, /result)"] --> API["Next.js Server API + 31-Perm RBAC"]
        API --> SB2["Supabase PostgreSQL 17"]
        SB2 --> ENR["student_enrollments (session+grade+roll)"]
        SB2 --> MRK["exam_marks UNIQUE(exam_id, student_id, subject_id)"]
        SB2 --> AUD["Atomic Receipts · Scheduled Publish · Backups"]
    end

    Now -->|"Phase 1 → 4 ক্রমান্বয় মাইগ্রেশন (Zero Data Loss)"| Target
```

---

## ৪. Proposed Changes — ৪-ধাপের বাস্তবায়ন রোডম্যাপ

### Phase 1: দ্রুত নিরাপত্তা, স্থিতিশীলতা ও হাইজিন (কম ঝুঁকি, দ্রুত ফল)
1. অব্যবহৃত Firebase রুট ফাইল ও শিম পরিষ্কারের প্ল্যান (`firebase.json`, `deploy-to-firebase.bat`, রুট ডকুমেন্টেশন ক্লিনআপ — শুধু যাচাইয়ের পর)।
2. **Sibling SMS Deduplication** ([smsService.ts](file:///C:/Users/QC/.gemini/antigravity/scratch/school-management-system/apps/web/src/services/smsService.ts)) — একই মোবাইল নম্বরে একাধিক সন্তানের SMS একত্রিত করে পাঠানো (তাত্ক্ষণিক খরচ সাশ্রয়)।
3. **Scheduled Result Publish (`publish_scheduled_at`)** — [examService.ts](file:///C:/Users/QC/.gemini/antigravity/scratch/school-management-system/apps/web/src/services/examService.ts) ও [publicResultHandler.ts](file:///C:/Users/QC/.gemini/antigravity/scratch/school-management-system/apps/web/src/lib/apiHandlers/publicResultHandler.ts)-এ নির্ধারিত সময়ে অটো-পাবলিশ সাপোর্ট।
4. **Auto-Attendance → Marksheet Sync (`student_exam_meta`)** — দৈনিক হাজিরা থেকে মোট কর্মদিবস, উপস্থিতি ও শ্রেণি শিক্ষকের মন্তব্য সরাসরি অফিশিয়াল মার্কশিটে অটো-লোড।
5. **প্রিন্ট ফন্ট ও সিঙ্গেল-বার হেডার স্ট্যান্ডার্ডাইজেশন** শুরু করা (`exam`, `students`, `finance` পেজে)।

### Phase 2: এন্টারপ্রাইজ ডেটা-ইনটেগ্রিটি ও গ্র্যানুলার RBAC (মূল ভিত্তি)
1. **নতুন Supabase SQL Migration** (`supabase/migrations/`):
   - `student_enrollments` টেবিল (সেশনভিত্তিক ইতিহাস — ২০২৫, ২০২৬, ২০২৭ কখনো মিশবে না!)
   - `marks` আপগ্রেড: `student_id`-ভিত্তিক ইউনিক ইনডেক্স (`(school_id, exam_id, student_id, subject_id)`) — পুরোনো রোল-ভিত্তিক কী থেকে ব্যাকওয়ার্ড-কম্প্যাটিবল রিড ফলব্যাকসহ।
   - `user_permissions` (PHP-এর **৩১টি দ্বিভাষিক পারমিশন ম্যাট্রিক্স**) + `/dashboard/users` UI আপডেট।
   - `exam_routines`, `attendance_devices`, `attendance_punches` টেবিল ও UI।
   - ফি রসিদ নম্বরের জন্য অ্যাটমিক PostgreSQL সিকোয়েন্স ফাংশন।
2. **DB Health ও Backup Verification কার্ড** (`/dashboard/settings`)।

### Phase 3: হাই-ভ্যালু পোর্টাল ও পাওয়ার এক্সাম ফিচার (`examassist-school-php` অনুপ্রাণিত)
1. **Student & Guardian Portal (`/student/`)** — Student ID + PIN/QR লগইন (হাজিরা, ফি বকেয়া, রুটিন, হোমওয়ার্ক, রেজাল্ট হিস্ট্রি)।
2. **QR Self-Registration (`/join/`)** — পোস্টার QR স্ক্যান করে শিক্ষার্থী/অভিভাবকের তথ্য সরাসরি অ্যাডমিন অ্যাপ্রুভাল কিউতে।
3. **Combined Multi-Exam Result Mode** — অর্ধ-বার্ষিক + বার্ষিক (কাস্টম ওয়েট %) মিলিয়ে চূড়ান্ত GPA ও মেধাক্রম।
4. **Auto-Fill Exam Routine Builder**, **Desk Seat Labels (12/18/21 per A4)**, এবং **Subject-wise / Legal Register Attendance Sheets**।
5. **ZKTeco Biometric Device Dashboard** (`late_cutoff_time`, কাঁচা পাঞ্চ লগ ও অটো-রোল রিকনসিলিয়েশন)।

### Phase 4: মডুলার রিফ্যাক্টরিং ও পূর্ণ SQL-First ট্রানজিশন
1. ১৫টি বড় ফাইল (`financeService.ts`, `supabaseSyncService.ts`, `result/page.tsx`, `OfficialMarksheetSheet.tsx` ইত্যাদি) ছোট, টেস্টেবল সাব-মডিউলে ভাগ করা (গড় < ৪০০–৫০০ লাইন)।
2. `localStorage`-ফার্স্ট প্যাটার্ন কমিয়ে মূল অপারেশনগুলো সরাসরি Supabase API + React Query/SWR ক্যাশে নেওয়া।
3. সব ড্যাশবোর্ড পেজে `h-14` একক স্টিকি বার ও শূন্য ESLint ওয়ার্নিং নিশ্চিত করা।

---

## User Review Required

> [!IMPORTANT]
> এটি একটি **বড় মাল্টি-ফেজ রোডম্যাপ** — একসাথে সব পরিবর্তন করলে ঝুঁকি বাড়বে। তাই ধাপে ধাপে (একবারে একটি Phase বা ১–২টি ফিচার) বাস্তবায়ন ও পূর্ণ টেস্ট (`tsc`, `eslint`, `vitest`, `VERCEL=1 npm run build`) করাই সবচেয়ে নিরাপদ।

## Open Questions

> [!NOTE]
> কোন অংশ দিয়ে শুরু করতে চান তা নির্বাচন করুন:
> 1. **বিকল্প A (দ্রুত ব্যবসায়িক উপকার — সুপারিশকৃত):** Phase 1 থেকে শুরু করা (**Sibling SMS Deduplication + Scheduled Result Publish + Marksheet Auto-Attendance + Exam Routine Auto-Fill**)।
> 2. **বিকল্প B (সিকিউরিটি ও RBAC):** PHP স্ক্রিপ্টের মতো **৩১-পারমিশন গ্র্যানুলার RBAC ম্যাট্রিক্স** ও `/dashboard/users` আপগ্রেড।
> 3. **বিকল্প C (নতুন পোর্টাল):** শিক্ষার্থী/অভিভাবকদের জন্য **`/student/` (ID+PIN+QR)** ও **`/join/` (QR ভর্তি/রেজিস্ট্রেশন)** পোর্টাল।
> 4. **বিকল্প D (মূল ডাটাবেস স্থায়িত্ব):** **`student_enrollments` ও `student_id`-ভিত্তিক `marks` SQL মাইগ্রেশন**।

---

## Verification Plan

### Automated Verification (প্রতিটি Phase বাস্তবায়নের পর)
```powershell
Set-Location "C:\Users\QC\.gemini\antigravity\scratch\school-management-system\apps\web"
npx tsc --noEmit
npx eslint <changed-files>
npx vitest run
$env:VERCEL = '1'; npm run build
```

### Manual Verification
- আপনার পছন্দের Phase-এর ফিচারগুলো বাস্তবায়নের পর প্রতিটি UI/প্রিন্ট/ডেটা ফ্লো (ডেস্কটপ + মোবাইল) ও সংশ্লিষ্ট ক্লাউড সিঙ্ক যাচাই করা হবে।
