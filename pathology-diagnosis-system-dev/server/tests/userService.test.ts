import { beforeAll, describe, expect, it } from 'vitest';
import './setup'; // 必须最先:设置临时 DATA_DIR
import { db } from '../src/db';
import { initDb } from '../src/db/init';
import { adminDeleteUser, approveUser, registerUser, rejectUser } from '../src/services/userService';
import type { ReqUser } from '../src/types';

/** 管理员注册审核:pending 建号 → 审核通过/拒绝 */

let tech: ReqUser;
let admin: ReqUser;

beforeAll(() => {
  initDb();
  const U = (username: string): ReqUser => {
    const row = db.prepare('SELECT id, username, name, role FROM users WHERE username = ?').get(username) as ReqUser;
    expect(row, `种子用户 ${username} 应存在`).toBeDefined();
    return row;
  };
  tech = U('tech1');
  admin = U('admin');
});

const suffix = () => Date.now() % 1000000;

describe('管理员注册审核', () => {
  it('注册管理员进入 pending;普通角色注册即 active', () => {
    const s1 = suffix();
    const a = registerUser(
      { username: `adm${s1}`, password: 'abcd1234', name: '待审管理员', role: '管理员', phone: `139${s1}` },
      true,
    );
    expect(a.status).toBe('pending');
    expect(
      db.prepare('SELECT status FROM users WHERE id = ?').get(a.id),
    ).toMatchObject({ status: 'pending' });

    const t = registerUser(
      { username: `tec${s1}`, password: 'abcd1234', name: '即时技师', role: '技师', phone: `138${s1}` },
      false,
    );
    expect(t.status).toBe('active');
  });

  it('重复工号/手机号被拒(409)', () => {
    const s1 = suffix();
    registerUser({ username: `dup${s1}`, password: 'abcd1234', name: 'A', role: '技师', phone: `137${s1}` }, false);
    expect(() =>
      registerUser({ username: `dup${s1}`, password: 'abcd1234', name: 'B', role: '技师', phone: `136${s1}` }, false),
    ).toThrowError(/工号已存在/);
    expect(() =>
      registerUser({ username: `dup${s1}x`, password: 'abcd1234', name: 'C', role: '技师', phone: `137${s1}` }, false),
    ).toThrowError(/手机号/);
  });

  it('非管理员不能审核(403)', () => {
    const s1 = suffix();
    const a = registerUser(
      { username: `adm${s1}`, password: 'abcd1234', name: '待审', role: '管理员', phone: `135${s1}` },
      true,
    );
    expect(() => approveUser(a.id, tech)).toThrowError(/仅管理员/);
    expect(() => rejectUser(a.id, tech)).toThrowError(/仅管理员/);
    rejectUser(a.id, admin); // 清理
  });

  it('通过审核:pending → active,申请人收到站内通知', () => {
    const s1 = suffix();
    const a = registerUser(
      { username: `adm${s1}`, password: 'abcd1234', name: '审核通过者', role: '管理员', phone: `134${s1}` },
      true,
    );
    approveUser(a.id, admin);
    expect(db.prepare('SELECT status FROM users WHERE id = ?').get(a.id)).toMatchObject({ status: 'active' });
    expect(
      db.prepare('SELECT COUNT(*) AS n FROM messages WHERE user_id = ? AND title LIKE ?').get(a.id, '%审核通过%'),
    ).toMatchObject({ n: 1 });
    // 已 active 的用户再审核被拒(409)
    expect(() => approveUser(a.id, admin)).toThrowError(/不在待审核/);
  });

  it('拒绝审核:删除待审账号', () => {
    const s1 = suffix();
    const a = registerUser(
      { username: `adm${s1}`, password: 'abcd1234', name: '被拒绝者', role: '管理员', phone: `133${s1}` },
      true,
    );
    rejectUser(a.id, admin);
    expect(db.prepare('SELECT id FROM users WHERE id = ?').get(a.id)).toBeUndefined();
  });
});

describe('管理员注销他人账号', () => {
  it('非管理员被拒(403)', () => {
    const s1 = suffix();
    const t = registerUser(
      { username: `del${s1}`, password: 'abcd1234', name: '待注销', role: '技师', phone: `132${s1}` },
      false,
    );
    expect(() => adminDeleteUser(t.id, tech)).toThrowError(/仅管理员/);
    adminDeleteUser(t.id, admin); // 清理
  });

  it('不能注销自己(400)、内置 admin 不可注销(403)', () => {
    expect(() => adminDeleteUser(admin.id, admin)).toThrowError(/不能注销自己/);
    // 另立一个已审核的管理员去注销内置 admin,应被拒
    const s1 = suffix();
    const other = registerUser(
      { username: `adm2${s1}`, password: 'abcd1234', name: '第二管理员', role: '管理员', phone: `159${s1}` },
      true,
    );
    approveUser(other.id, admin);
    const otherAdmin: ReqUser = { ...admin, id: other.id };
    const builtin = db.prepare("SELECT id FROM users WHERE username = 'admin'").get() as { id: number };
    expect(() => adminDeleteUser(builtin.id, otherAdmin)).toThrowError(/内置管理员/);
    adminDeleteUser(other.id, admin); // 清理
  });

  it('注销:清理用户行/AI 会话/站内信,工号释放可重新注册', () => {
    const s1 = suffix();
    const t = registerUser(
      { username: `gone${s1}`, password: 'abcd1234', name: '将被注销', role: '初检医师', phone: `131${s1}` },
      false,
    );
    // 造一条站内信与 AI 会话
    db.prepare('INSERT INTO messages (user_id, title, content, is_read, created_at) VALUES (?, ?, ?, 0, ?)').run(
      t.id, '测试通知', '内容', '2026-01-01 00:00:00',
    );
    const conv = db
      .prepare('INSERT INTO ai_conversations (user_id, title, created_at, updated_at) VALUES (?, ?, ?, ?)')
      .run(t.id, '测试会话', '2026-01-01 00:00:00', '2026-01-01 00:00:00');
    db.prepare('INSERT INTO ai_messages (conversation_id, role, content, created_at) VALUES (?, ?, ?, ?)').run(
      Number(conv.lastInsertRowid), 'user', 'hi', '2026-01-01 00:00:00',
    );

    adminDeleteUser(t.id, admin);

    expect(db.prepare('SELECT id FROM users WHERE id = ?').get(t.id)).toBeUndefined();
    expect(db.prepare('SELECT COUNT(*) AS n FROM messages WHERE user_id = ?').get(t.id)).toMatchObject({ n: 0 });
    expect(db.prepare('SELECT COUNT(*) AS n FROM ai_conversations WHERE user_id = ?').get(t.id)).toMatchObject({ n: 0 });
    expect(db.prepare('SELECT COUNT(*) AS n FROM ai_messages WHERE conversation_id = ?').get(Number(conv.lastInsertRowid))).toMatchObject({ n: 0 });
    // 工号释放:同工号可重新注册
    const again = registerUser(
      { username: `gone${s1}`, password: 'abcd1234', name: '新同号', role: '技师', phone: `130${s1}` },
      false,
    );
    expect(again.status).toBe('active');
  });
});
