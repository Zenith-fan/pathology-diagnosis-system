CREATE TABLE IF NOT EXISTS users (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  username TEXT NOT NULL UNIQUE,
  password TEXT NOT NULL,
  name TEXT NOT NULL,
  role TEXT NOT NULL CHECK (role IN ('技师','初检医师','审核医师','管理员')),
  gender TEXT CHECK (gender IN ('男','女')),
  bio TEXT NOT NULL DEFAULT '',
  avatar TEXT,
  phone TEXT,
  email TEXT,
  token_version INTEGER NOT NULL DEFAULT 0,
  must_change_pw INTEGER NOT NULL DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('pending','active')),
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS patients (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  gender TEXT NOT NULL CHECK (gender IN ('男','女')),
  age INTEGER NOT NULL CHECK (age >= 0 AND age <= 150),
  age_unit TEXT NOT NULL DEFAULT '岁' CHECK (age_unit IN ('岁','月','天')),
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_patients_name ON patients(name);

CREATE TABLE IF NOT EXISTS cases (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  pathology_no TEXT NOT NULL UNIQUE,
  patient_id INTEGER NOT NULL REFERENCES patients(id),
  visit_type TEXT NOT NULL CHECK (visit_type IN ('住院','门诊')),
  visit_no TEXT NOT NULL,
  department TEXT NOT NULL,
  submitting_doctor TEXT NOT NULL,
  specimen_type TEXT NOT NULL CHECK (specimen_type IN ('常规石蜡','冰冻切片','细胞学','免疫组化')),
  body_site TEXT NOT NULL,
  specimen_count INTEGER NOT NULL DEFAULT 1 CHECK (specimen_count >= 1),
  clinical_diagnosis TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT '待取材' CHECK (status IN ('待取材','待制片','待初诊','待审核','已签发','已作废')),
  received_at TEXT NOT NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_cases_status ON cases(status);
CREATE INDEX IF NOT EXISTS idx_cases_received_at ON cases(received_at);
CREATE INDEX IF NOT EXISTS idx_cases_patient_id ON cases(patient_id);
CREATE INDEX IF NOT EXISTS idx_cases_visit_no ON cases(visit_no);

CREATE TABLE IF NOT EXISTS reports (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  case_id INTEGER NOT NULL UNIQUE REFERENCES cases(id),
  gross_description TEXT NOT NULL DEFAULT '',
  microscopic_description TEXT NOT NULL DEFAULT '',
  diagnosis TEXT NOT NULL DEFAULT '',
  remarks TEXT NOT NULL DEFAULT '',
  diagnosis_category TEXT CHECK (diagnosis_category IN ('恶性','良性','交界性','炎症','其他')),
  gross_images TEXT NOT NULL DEFAULT '[]',
  micro_images TEXT NOT NULL DEFAULT '[]',
  preliminary_by_id INTEGER,
  preliminary_by_name TEXT NOT NULL DEFAULT '',
  preliminary_at TEXT,
  reviewed_by_id INTEGER,
  reviewed_by_name TEXT NOT NULL DEFAULT '',
  reviewed_at TEXT,
  issued_at TEXT
);

CREATE TABLE IF NOT EXISTS case_events (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  case_id INTEGER NOT NULL REFERENCES cases(id),
  action TEXT NOT NULL CHECK (action IN ('register','sample','prepare','submit-diagnosis','approve','reject','void','report-save')),
  from_status TEXT,
  to_status TEXT NOT NULL,
  operator_id INTEGER NOT NULL,
  operator_name TEXT NOT NULL,
  operator_role TEXT NOT NULL,
  remark TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_case_events_case_id ON case_events(case_id);

CREATE TABLE IF NOT EXISTS ai_conversations (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL REFERENCES users(id),
  title TEXT NOT NULL DEFAULT '新会话',
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_ai_conv_user ON ai_conversations(user_id);

CREATE TABLE IF NOT EXISTS ai_messages (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  conversation_id INTEGER NOT NULL REFERENCES ai_conversations(id),
  role TEXT NOT NULL CHECK (role IN ('user','assistant')),
  content TEXT NOT NULL,
  prompt_tokens INTEGER,
  completion_tokens INTEGER,
  total_tokens INTEGER,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_ai_msg_conv ON ai_messages(conversation_id);

CREATE TABLE IF NOT EXISTS specimens (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  case_id INTEGER NOT NULL REFERENCES cases(id),
  specimen_no TEXT NOT NULL,
  block_no TEXT NOT NULL DEFAULT '',
  slide_no TEXT NOT NULL DEFAULT '',
  site TEXT NOT NULL DEFAULT '',
  note TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_specimens_case ON specimens(case_id);

CREATE TABLE IF NOT EXISTS ihc_results (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  case_id INTEGER NOT NULL REFERENCES cases(id),
  antibody TEXT NOT NULL,
  positive_rate TEXT NOT NULL DEFAULT '',
  intensity TEXT NOT NULL DEFAULT '',
  location TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_ihc_case ON ihc_results(case_id);

CREATE TABLE IF NOT EXISTS report_versions (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  case_id INTEGER NOT NULL REFERENCES cases(id),
  snapshot TEXT NOT NULL,
  operator_id INTEGER,
  operator_name TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_report_versions_case ON report_versions(case_id);

CREATE TABLE IF NOT EXISTS messages (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL REFERENCES users(id),
  title TEXT NOT NULL,
  content TEXT NOT NULL DEFAULT '',
  case_id INTEGER,
  link TEXT,
  is_read INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_messages_user ON messages(user_id, is_read);

-- AI 图像辅助诊断结果(model-service /api/v1/inference 的入库留痕)
CREATE TABLE IF NOT EXISTS ai_image_results (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  case_id INTEGER NOT NULL REFERENCES cases(id),
  image_path TEXT NOT NULL,
  image_content_type TEXT NOT NULL DEFAULT '',
  image_size_bytes INTEGER NOT NULL DEFAULT 0,
  image_width INTEGER,
  image_height INTEGER,
  image_sha256 TEXT NOT NULL DEFAULT '',
  request_id TEXT NOT NULL,
  inference_id TEXT NOT NULL UNIQUE,
  model_name TEXT NOT NULL,
  model_version TEXT NOT NULL,
  model_backend TEXT NOT NULL,
  task TEXT NOT NULL,
  labelset_version TEXT NOT NULL,
  primary_label TEXT NOT NULL CHECK (primary_label IN ('benign','malignant')),
  primary_display TEXT NOT NULL,
  category TEXT NOT NULL,
  confidence REAL NOT NULL,
  scores_json TEXT NOT NULL,
  summary TEXT NOT NULL DEFAULT '',
  warnings_json TEXT NOT NULL DEFAULT '[]',
  disclaimer TEXT NOT NULL,
  latency_ms INTEGER,
  operator_id INTEGER NOT NULL,
  operator_name TEXT NOT NULL,
  review_status TEXT NOT NULL DEFAULT 'pending' CHECK (review_status IN ('pending','accepted','rejected')),
  reviewed_by_id INTEGER,
  reviewed_by_name TEXT NOT NULL DEFAULT '',
  reviewed_at TEXT,
  review_remark TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_ai_image_case ON ai_image_results(case_id, created_at DESC);


-- 报告站内投递记录（收件人在消息通知中查看，点击直达报告打印/PDF 页）
CREATE TABLE IF NOT EXISTS report_deliveries (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  case_id INTEGER NOT NULL REFERENCES cases(id),
  recipient TEXT NOT NULL,
  recipient_user_id INTEGER REFERENCES users(id),
  subject TEXT NOT NULL DEFAULT '',
  message TEXT NOT NULL DEFAULT '',
  channel TEXT NOT NULL DEFAULT 'inapp',
  status TEXT NOT NULL CHECK (status IN ('sent','simulated','failed')),
  error_message TEXT NOT NULL DEFAULT '',
  operator_id INTEGER NOT NULL,
  operator_name TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_report_deliveries_case
  ON report_deliveries(case_id, created_at DESC);
