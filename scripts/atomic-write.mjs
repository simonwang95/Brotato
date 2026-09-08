// P2-4：原子写入基础设施。
// 所有「稳定数据」的落盘都必须经过暂存（staging）+ 校验 + 原子替换，
// 保证任何失败路径都不会留下半新半旧的数据。
import { existsSync, mkdirSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { basename, dirname, join } from "node:path";

// 原子单文件写入：先写同目录临时文件，再 rename 覆盖目标。
// rename 在同一文件系统内是原子的；失败时临时文件会被清理。
export function atomicWriteFile(finalPath, content) {
  const dir = dirname(finalPath);
  mkdirSync(dir, { recursive: true });
  const tempPath = join(
    dir,
    `.${basename(finalPath)}.${process.pid}.${Date.now()}.tmp`,
  );
  writeFileSync(tempPath, content);
  try {
    renameSync(tempPath, finalPath);
  } catch (error) {
    rmSync(tempPath, { force: true });
    throw error;
  }
}

// 原子目录替换：final → backup，staging → final，删除 backup。
// 要求 final 与 staging 位于同一文件系统（同一父目录）内。
export function atomicSwapDirectory(finalDir, stagingDir) {
  const backupDir = `${finalDir}.backup-${process.pid}-${Date.now()}`;
  if (existsSync(finalDir)) renameSync(finalDir, backupDir);
  mkdirSync(dirname(finalDir), { recursive: true });
  try {
    renameSync(stagingDir, finalDir);
  } catch (error) {
    // 回滚：把 backup 换回 final
    if (existsSync(backupDir) && !existsSync(finalDir)) {
      renameSync(backupDir, finalDir);
    }
    throw error;
  }
  rmSync(backupDir, { recursive: true, force: true });
}

// 在 parentDir 下创建暂存目录：<parentDir>/.staging-<name>-<pid>-<rand>
export function makeStagingDir(parentDir, name) {
  mkdirSync(parentDir, { recursive: true });
  const rand = Math.random().toString(36).slice(2, 8);
  const stagingDir = join(parentDir, `.staging-${name}-${process.pid}-${rand}`);
  mkdirSync(stagingDir, { recursive: true });
  return stagingDir;
}

// 清理暂存目录（失败路径调用，保证不残留）
export function removeStaging(stagingDir) {
  if (stagingDir) rmSync(stagingDir, { recursive: true, force: true });
}
