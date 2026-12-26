import { db } from './index';

/**
 * 版本化数据库迁移:PRAGMA user_version 记录当前版本,启动时按序执行 version 更大的迁移。
 * 每个迁移 = { version, name, up },只追加不修改,事务内执行并更新版本号。
 * (零依赖实现 umzug 式管理;历史手写的 PRAGMA table_info 判断已收编为 v1/v2)
 */

interface Migration {
  version: number;
  name: string;
  up: () => void;
}

const MIGRATIONS: Migration[] = [
  {
    version: 1,
    name: 'users 个人中心字段(gender/bio/avatar/phone/email) + 预置账号联系方式回填',
    up: () => {
      const cols = new Set(
        (db.prepare('PRAGMA table_info(users)').all() as Array<{ name: string }>).map((c) => c.name),
      );
      if (!cols.has('gender')) db.exec("ALTER TABLE users ADD COLUMN gender TEXT CHECK (gender IN ('男','女'))");
      if (!cols.has('bio')) db.exec("ALTER TABLE users ADD COLUMN bio TEXT NOT NULL DEFAULT ''");
      if (!cols.has('avatar')) db.exec('ALTER TABLE users ADD COLUMN avatar TEXT');
      if (!cols.has('phone')) db.exec('ALTER TABLE users ADD COLUMN phone TEXT');
      if (!cols.has('email')) db.exec('ALTER TABLE users ADD COLUMN email TEXT');
      const DEMO_CONTACTS: Array<[string, string, string]> = [
        ['tech1', '13800000001', 'tech1@demo.hosp.cn'],
        ['patho1', '13800000002', 'patho1@demo.hosp.cn'],
        ['patho2', '13800000003', 'patho2@demo.hosp.cn'],
        ['admin', '13800000004', 'admin@demo.hosp.cn'],
      ];
      for (const [username, phone, email] of DEMO_CONTACTS) {
        db.prepare(
          'UPDATE users SET phone = ?, email = ? WHERE username = ? AND phone IS NULL AND email IS NULL',
        ).run(phone, email, username);
      }
    },
  },
  {
    version: 2,
    name: 'reports 报告图片列(gross_images/micro_images)',
    up: () => {
      const cols = new Set(
        (db.prepare('PRAGMA table_info(reports)').all() as Array<{ name: string }>).map((c) => c.name),
      );
      if (!cols.has('gross_images')) db.exec("ALTER TABLE reports ADD COLUMN gross_images TEXT NOT NULL DEFAULT '[]'");
      if (!cols.has('micro_images')) db.exec("ALTER TABLE reports ADD COLUMN micro_images TEXT NOT NULL DEFAULT '[]'");
    },
  },
  {
    version: 3,
    name: 'AI 会话表(ai_conversations/ai_messages)',
    up: () => {
      db.exec(`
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
          created_at TEXT NOT NULL
        );
        CREATE INDEX IF NOT EXISTS idx_ai_msg_conv ON ai_messages(conversation_id);
      `);
    },
  },
  {
    version: 4,
    name: 'ai_messages token 用量列(prompt/completion/total_tokens)',
    up: () => {
      const cols = new Set(
        (db.prepare('PRAGMA table_info(ai_messages)').all() as Array<{ name: string }>).map((c) => c.name),
      );
      if (!cols.has('prompt_tokens')) db.exec('ALTER TABLE ai_messages ADD COLUMN prompt_tokens INTEGER');
      if (!cols.has('completion_tokens')) db.exec('ALTER TABLE ai_messages ADD COLUMN completion_tokens INTEGER');
      if (!cols.has('total_tokens')) db.exec('ALTER TABLE ai_messages ADD COLUMN total_tokens INTEGER');
    },
  },
  {
    version: 5,
    name: '实物流程与协作表(specimens/ihc_results/report_versions/messages)',
    up: () => {
      db.exec(`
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
          is_read INTEGER NOT NULL DEFAULT 0,
          created_at TEXT NOT NULL
        );
        CREATE INDEX IF NOT EXISTS idx_messages_user ON messages(user_id, is_read);
      `);
    },
  },
  {
    version: 6,
    name: 'users.token_version(主动吊销) + must_change_pw(弱口令首登强改)',
    up: () => {
      const cols = new Set(
        (db.prepare('PRAGMA table_info(users)').all() as Array<{ name: string }>).map((c) => c.name),
      );
      if (!cols.has('token_version')) db.exec('ALTER TABLE users ADD COLUMN token_version INTEGER NOT NULL DEFAULT 0');
      if (!cols.has('must_change_pw')) db.exec('ALTER TABLE users ADD COLUMN must_change_pw INTEGER NOT NULL DEFAULT 0');
      // 演示弱口令账号标记首登强制改密(已有库不动,仅种子库/显式标记生效)
    },
  },
  {
    version: 7,
    name: 'users.status(管理员注册审核:pending 待审 / active 正常)',
    up: () => {
      const cols = new Set(
        (db.prepare('PRAGMA table_info(users)').all() as Array<{ name: string }>).map((c) => c.name),
      );
      if (!cols.has('status')) {
        db.exec("ALTER TABLE users ADD COLUMN status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('pending','active'))");
      }
    },
  },
  {
    version: 8,
    name: 'messages.link(站内通知通用跳转链接,如 /users 审核页)',
    up: () => {
      const cols = new Set(
        (db.prepare('PRAGMA table_info(messages)').all() as Array<{ name: string }>).map((c) => c.name),
      );
      if (!cols.has('link')) db.exec('ALTER TABLE messages ADD COLUMN link TEXT');
    },
  },
  {
    version: 9,
    name: 'AI 图像辅助诊断结果表(ai_image_results)',
    up: () => {
      db.exec(`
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
      `);
    },
  },
  {
    version: 10,
    name: '报告发送记录表(report_deliveries)',
    up: () => {
      db.exec(`
        CREATE TABLE IF NOT EXISTS report_deliveries (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          case_id INTEGER NOT NULL REFERENCES cases(id),
          recipient TEXT NOT NULL,
          subject TEXT NOT NULL DEFAULT '',
          message TEXT NOT NULL DEFAULT '',
          channel TEXT NOT NULL DEFAULT 'email',
          status TEXT NOT NULL CHECK (status IN ('sent','simulated','failed')),
          error_message TEXT NOT NULL DEFAULT '',
          operator_id INTEGER NOT NULL,
          operator_name TEXT NOT NULL DEFAULT '',
          created_at TEXT NOT NULL
        );
        CREATE INDEX IF NOT EXISTS idx_report_deliveries_case
          ON report_deliveries(case_id, created_at DESC);
      `);
    },
  },
  {
    version: 11,
    name: 'report_deliveries.recipient_user_id(站内报告投递收件人)',
    up: () => {
      const cols = new Set(
        (db.prepare('PRAGMA table_info(report_deliveries)').all() as Array<{ name: string }>).map((c) => c.name),
      );
      if (!cols.has('recipient_user_id')) {
        db.exec('ALTER TABLE report_deliveries ADD COLUMN recipient_user_id INTEGER REFERENCES users(id)');
      }
    },
  },
];

/** 启动时执行:应用所有 version > user_version 的迁移 */
export function runMigrations(): void {
  const current = (db.prepare('PRAGMA user_version').get() as { user_version: number }).user_version;
  const pending = MIGRATIONS.filter((m) => m.version > current);
  if (pending.length === 0) return;
  for (const m of pending) {
    const txn = db.transaction(() => {
      m.up();
      db.pragma(`user_version = ${m.version}`);
    });
    txn();
    console.log(`迁移 v${m.version}: ${m.name}`);
  }
}
