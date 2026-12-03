import { createHash } from "node:crypto";
import { readdir, stat } from "node:fs/promises";
import { readFile } from "node:fs/promises";
import path from "node:path";

const TABLE_EXTENSIONS = [".csv", ".json"];
const TEXT_EXTENSIONS = [".txt", ".md"];
const SUPPORTED_EXTENSIONS = [
  ...TABLE_EXTENSIONS,
  ...TEXT_EXTENSIONS,
  ".pdf",
  ".jpg",
  ".jpeg",
  ".xlsx",
];
const JUNK_NAMES = [".DS_Store", "Thumbs.db", "desktop.ini"];

const normalizeFileName = (name) => {
  const extension = path.extname(name);
  let baseName = path.basename(name, extension).toLowerCase();

  if (baseName.startsWith("копия ")) {
    baseName = baseName.slice("копия ".length);
  }

  baseName = baseName.replace(/\s+\(\d+\)$/, "");

  return `${baseName}${extension.toLowerCase()}`;
};

const getFileType = (extension) => {
  const normalizedExtension = extension.toLowerCase();

  if (TABLE_EXTENSIONS.includes(normalizedExtension)) {
    return "табличный документ";
  }

  if (!normalizedExtension || TEXT_EXTENSIONS.includes(normalizedExtension)) {
    return "текстовый документ";
  }

  return "непарсимый";
};

const getFileStatus = ({ name, extension, size, type }) => {
  const normalizedExtension = extension.toLowerCase();

  if (JUNK_NAMES.includes(name) || size === 0) {
    return "постороннее";
  }

  if (normalizedExtension && !SUPPORTED_EXTENSIONS.includes(normalizedExtension)) {
    return "постороннее";
  }

  if (type === "непарсимый") {
    return "требует ручного разбора";
  }

  return "документ";
};

const collectFiles = async (directory) => {
  const entries = await readdir(directory, { withFileTypes: true });
  const files = entries.filter((entry) => entry.isFile());

  return Promise.all(
    files.map(async (file) => {
      const filePath = path.join(directory, file.name);
      const fileStats = await stat(filePath);
      const content = await readFile(filePath);
      const extension = path.extname(file.name);
      const type = getFileType(extension);
      const status = getFileStatus({
        name: file.name,
        extension,
        size: fileStats.size,
        type,
      });
      const hash = createHash("sha256").update(content).digest("hex");

      return {
        path: filePath,
        name: file.name,
        normalizedName: normalizeFileName(file.name),
        extension,
        size: fileStats.size,
        type,
        status,
        hash,
        duplicateOf: "",
      };
    }),
  );
};

const findDuplicates = (files) => {
  const filesByPath = new Map(files.map((file) => [file.path, file]));
  const sortedFiles = files
    .map((file) => file.path)
    .sort()
    .map((filePath) => filesByPath.get(filePath));
  const primaryByHash = new Map();
  const primaryByName = new Map();

  for (const file of sortedFiles) {
    const hashMatch = primaryByHash.get(file.hash);
    const nameMatch = primaryByName.get(file.normalizedName);
    let primaryPath = hashMatch ?? nameMatch;

    if (hashMatch && nameMatch && hashMatch !== nameMatch) {
      primaryPath = hashMatch < nameMatch ? hashMatch : nameMatch;
    }

    if (primaryPath) {
      file.duplicateOf = primaryPath;
      continue;
    }

    primaryByHash.set(file.hash, file.path);
    primaryByName.set(file.normalizedName, file.path);
  }

  const duplicates = sortedFiles.filter((file) => file.duplicateOf);
  const groups = new Set(duplicates.map((file) => file.duplicateOf));

  return { duplicateCount: duplicates.length, groupCount: groups.size };
};

export const runFiles = async ({ directory }) => {
  const files = await collectFiles(directory);
  const { duplicateCount, groupCount } = findDuplicates(files);
  console.log(`Файлов найдено: ${files.length}`);
  console.log(
    `Табличных документов: ${files.filter((file) => file.type === "табличный документ").length}, ` +
      `текстовых: ${files.filter((file) => file.type === "текстовый документ").length}, ` +
      `непарсимых: ${files.filter((file) => file.type === "непарсимый").length}`,
  );
  console.log(
    `Документов: ${files.filter((file) => file.status === "документ").length}, ` +
      `требуют ручного разбора: ${files.filter((file) => file.status === "требует ручного разбора").length}, ` +
      `посторонних: ${files.filter((file) => file.status === "постороннее").length}`,
  );
  console.log(`Дубликатов найдено: ${duplicateCount} в ${groupCount} группах`);
};
