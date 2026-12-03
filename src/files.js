import { createHash } from "node:crypto";
import { mkdir, readFile, readdir, stat, writeFile } from "node:fs/promises";
import path from "node:path";
import { parse } from "csv-parse/sync";
import { stringify } from "csv-stringify/sync";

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

export const parseTable = (content, extension) => {
  if (extension.toLowerCase() === ".json") {
    const rows = JSON.parse(content);
    const columns = rows.length > 0 ? Object.keys(rows[0]) : [];

    return { columns, rows };
  }

  const [columns = [], ...rows] = parse(content, {
    bom: true,
    delimiter: [",", ";"],
    skip_empty_lines: true,
    relax_column_count: true,
  });

  return { columns, rows };
};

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

export const collectFiles = async (directory) => {
  const entries = await readdir(directory, {
    withFileTypes: true,
    recursive: true,
  });
  const files = entries.filter((entry) => entry.isFile());

  return Promise.all(
    files.map(async (file) => {
      const filePath = path.join(file.parentPath, file.name);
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

const toRegistryPath = (filePath) => filePath.split(path.sep).join("/");

const createRegistryRows = async (files) =>
  Promise.all(
    files.map(async (file) => {
      let rowCount = "";
      let columns = "";

      if (file.type === "табличный документ" && file.status === "документ") {
        const content = await readFile(file.path, "utf8");
        const table = parseTable(content, file.extension);
        rowCount = table.rows.length;
        columns = table.columns.join("; ");
      }

      return [
        toRegistryPath(file.path),
        file.name,
        file.type,
        file.size,
        file.hash,
        file.status,
        file.duplicateOf ? toRegistryPath(file.duplicateOf) : "",
        rowCount,
        columns,
      ];
    }),
  );

export const runFiles = async ({ directory, out = "./out" }) => {
  const files = await collectFiles(directory);
  const { duplicateCount, groupCount } = findDuplicates(files);
  const registry = [
    [
      "путь",
      "имя",
      "тип",
      "размер",
      "хеш",
      "статус",
      "основная копия",
      "строк",
      "колонки",
    ],
    ...(await createRegistryRows(files)),
  ];
  await mkdir(out, { recursive: true });
  const registryPath = path.join(out, "registry.csv");
  await writeFile(registryPath, stringify(registry), "utf8");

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
  console.log(`Реестр: ${toRegistryPath(registryPath)}`);
};
