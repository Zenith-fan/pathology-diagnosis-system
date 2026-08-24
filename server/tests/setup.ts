import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

/**
 * 测试环境:每个测试文件独立的临时数据目录(在导入任何业务模块之前执行)。
 * config.ts 启动即读 env,故必须在此设置 DATA_DIR。
 */
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'pathology-test-'));
process.env.DATA_DIR = tmp;
process.env.LOG_LEVEL = 'error';

// 引导独立数据库(建表+种子),供 caseService 测试使用
import('../src/db/init').then(() => {
  console.log(`[test-setup] 临时库: ${tmp}`);
});
