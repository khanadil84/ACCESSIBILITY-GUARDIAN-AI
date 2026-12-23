import {
  copyFileSync,
  existsSync,
  mkdirSync,
  readFileSync,
  realpathSync,
  renameSync,
  unlinkSync,
  writeFileSync
} from "node:fs";

import path from "node:path";
import { randomUUID } from "node:crypto";

export interface ApprovedRepairRequest {
  projectRoot: string;
  filePath: string;
  expectedText: string;
  replacementText: string;
  approved: boolean;
  approvedBy: string;
  approvalReason: string;
}

export interface RepairResult {
  success: boolean;
  repairId: string;
  filePath: string;
  backupPath?: string;
  message: string;
  timestamp: string;
}

export interface RepairFileOperations {
  writeTemporaryFile(filePath: string, content: string): void;
  replaceFile(temporaryPath: string, targetPath: string): void;
  removeTemporaryFile(filePath: string): void;
}

const defaultFileOperations: RepairFileOperations = {
  writeTemporaryFile: (filePath, content) => writeFileSync(filePath, content, { encoding: "utf8", flag: "wx" }),
  replaceFile: (temporaryPath, targetPath) => renameSync(temporaryPath, targetPath),
  removeTemporaryFile: filePath => unlinkSync(filePath)
};

export function applyApprovedRepair(
  request: ApprovedRepairRequest,
  fileOperations: RepairFileOperations = defaultFileOperations
): RepairResult {
  const repairId = `repair-${randomUUID()}`;
  const timestamp = new Date().toISOString();

  const reject = (message: string): RepairResult => ({
    success: false,
    repairId,
    filePath: request.filePath,
    message,
    timestamp
  });

  if (request.approved !== true) {
    return reject("Repair rejected: explicit human approval is required.");
  }

  if (!request.approvedBy.trim() || !request.approvalReason.trim()) {
    return reject("Repair rejected: approval identity and reason are required.");
  }

  if (!request.expectedText || !request.replacementText) {
    return reject("Repair rejected: expected and replacement text are required.");
  }

  try {
    const root = realpathSync(request.projectRoot);
    const target = realpathSync(
      path.resolve(root, request.filePath)
    );

    const relativePath = path.relative(root, target);

    if (
      relativePath === "" ||
      relativePath.startsWith("..") ||
      path.isAbsolute(relativePath)
    ) {
      return reject("Repair rejected: target must be a file inside the authorized project.");
    }

    if (![".html", ".htm"].includes(path.extname(target).toLowerCase())) {
      return reject("Repair rejected: only HTML files are supported initially.");
    }

    if (!existsSync(target)) {
      return reject("Repair rejected: target file does not exist.");
    }

    const original = readFileSync(target, "utf8");

    const firstIndex = original.indexOf(request.expectedText);

    if (firstIndex === -1) {
      return reject("Repair rejected: expected text was not found. No changes made.");
    }

    if (original.indexOf(
      request.expectedText,
      firstIndex + request.expectedText.length
    ) !== -1) {
      return reject("Repair rejected: expected text is ambiguous. It occurs more than once.");
    }

    const updated = original.replace(
      request.expectedText,
      request.replacementText
    );

    const backupDirectory = path.join(
      root,
      ".accessibility-guardian",
      "backups"
    );

    mkdirSync(backupDirectory, { recursive: true });

    const backupPath = path.join(
      backupDirectory,
      `${path.basename(target)}.${repairId}.bak`
    );

    copyFileSync(target, backupPath);

    const temporaryPath = `${target}.${repairId}.tmp`;
    try {
      fileOperations.writeTemporaryFile(temporaryPath, updated);
      fileOperations.replaceFile(temporaryPath, target);
    } catch (error) {
      try {
        fileOperations.removeTemporaryFile(temporaryPath);
      } catch {
        // The temp file may not have been created or may have already been moved.
      }
      throw new Error(
        `Atomic write failed. Original backup preserved at ${backupPath}. ${
          error instanceof Error ? error.message : String(error)
        }`
      );
    }

    return {
      success: true,
      repairId,
      filePath: request.filePath,
      backupPath: path.relative(root, backupPath),
      message: `Approved repair applied by ${request.approvedBy}: ${request.approvalReason}`,
      timestamp
    };
  } catch (error) {
    return reject(
      error instanceof Error ? error.message : "Unknown repair error."
    );
  }
}
