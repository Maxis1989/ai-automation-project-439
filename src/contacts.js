import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { stringify } from "csv-stringify/sync";

import { collectFiles, parseTable } from "./files.js";
import { writeReports } from "./reports.js";

const columnMap = {
  имя: ["имя", "фио", "name"],
  телефон: ["телефон", "моб. телефон", "phone"],
  почта: ["почта", "e-mail", "email"],
};
const EMPTY_VALUES = ["-", "—", "n/a", "null"];
const DIGITS = "0123456789";

const normalizeColumn = (column) => column.trim().toLowerCase();
const compareFilePaths = (first, second) =>
  first.path < second.path ? -1 : first.path > second.path ? 1 : 0;

const getOptionalValue = (value) => {
  const normalizedValue = String(value ?? "").trim();

  if (!normalizedValue || EMPTY_VALUES.includes(normalizedValue.toLowerCase())) {
    return "";
  }

  return normalizedValue;
};

const normalizePhone = (value) => {
  const optionalValue = getOptionalValue(value);

  if (!optionalValue) {
    return { value: "", rejected: false };
  }

  const digits = [...optionalValue].filter((character) => DIGITS.includes(character)).join("");

  if (digits.length !== 10 && digits.length !== 11) {
    return { value: "", rejected: true };
  }

  return {
    value: digits.length === 10 ? `7${digits}` : `7${digits.slice(1)}`,
    rejected: false,
  };
};

const normalizeEmail = (value) => {
  const normalizedValue = getOptionalValue(value).toLowerCase();

  if (!normalizedValue) {
    return { value: "", rejected: false };
  }

  const parts = normalizedValue.split("@");
  if (parts.length !== 2 || parts.some((part) => part.length === 0)) {
    return { value: "", rejected: true };
  }

  return { value: normalizedValue, rejected: false };
};

const normalizeName = (value) => {
  const normalizedValue = getOptionalValue(value);

  if (!normalizedValue) {
    return "";
  }

  return normalizedValue
    .split(/\s+/)
    .map((word) => word[0].toUpperCase() + word.slice(1).toLowerCase())
    .join(" ");
};

const getColumnFields = () =>
  new Map(
    Object.entries(columnMap).flatMap(([field, aliases]) =>
      aliases.map((alias) => [normalizeColumn(alias), field]),
    ),
  );

const readContactExport = async (file, columnFields) => {
  const content = await readFile(file.path, "utf8");
  const { columns, rows } = parseTable(content, file.extension);
  const fields = columns.map((column) => columnFields.get(normalizeColumn(column)));
  const isContactExport = fields.includes("телефон") || fields.includes("почта");

  if (!isContactExport) {
    return undefined;
  }

  const unknownColumns = columns.filter((column) => !columnFields.has(normalizeColumn(column)));
  const records = rows.map((row) => {
    const record = {
      имя: "",
      телефон: "",
      почта: "",
      источник: file.name,
    };

    columns.forEach((column, index) => {
      const field = fields[index];

      if (field) {
        record[field] = Array.isArray(row) ? row[index] ?? "" : row[column] ?? "";
      }
    });

    return record;
  });
  let rejectedValueCount = 0;
  const normalizedRecords = records.map((record) => {
    const phone = normalizePhone(record.телефон);
    const email = normalizeEmail(record.почта);
    rejectedValueCount += Number(phone.rejected) + Number(email.rejected);

    return {
      ...record,
      имя: normalizeName(record.имя),
      телефон: phone.value,
      почта: email.value,
    };
  });

  return { records: normalizedRecords, unknownColumns, rejectedValueCount };
};

const mergeContacts = (records) => {
  const contactsByKey = new Map();
  let recordsWithoutIdentity = 0;

  for (const record of records) {
    const key = record.телефон
      ? `телефон:${record.телефон}`
      : record.почта
        ? `почта:${record.почта}`
        : "";

    if (!key) {
      recordsWithoutIdentity += 1;
      continue;
    }

    const contact = contactsByKey.get(key);

    if (!contact) {
      contactsByKey.set(key, {
        имя: record.имя,
        телефон: record.телефон,
        почта: record.почта,
        источники: [record.источник],
      });
      continue;
    }

    contact.имя ||= record.имя;
    contact.телефон ||= record.телефон;
    contact.почта ||= record.почта;

    if (!contact.источники.includes(record.источник)) {
      contact.источники.push(record.источник);
    }
  }

  return {
    contacts: [...contactsByKey.values()],
    recordsWithoutIdentity,
  };
};

const writeContacts = async (contacts, out) => {
  const rows = [
    ["имя", "телефон", "почта", "источники"],
    ...contacts.map((contact) => [
      contact.имя,
      contact.телефон,
      contact.почта,
      contact.источники.join("; "),
    ]),
  ];
  await mkdir(out, { recursive: true });
  const outputPath = path.join(out, "contacts.csv");
  await writeFile(outputPath, stringify(rows), "utf8");

  return outputPath.split(path.sep).join("/");
};

export const runContacts = async ({ directory, out = "./out" }) => {
  const files = await collectFiles(directory);
  const tabularFiles = files
    .filter((file) => file.type === "табличный документ" && file.size > 0)
    .sort(compareFilePaths);
  const columnFields = getColumnFields();
  const records = [];
  const unknownColumns = [];
  const exportSummaries = [];
  let exportCount = 0;
  let rejectedValueCount = 0;

  for (const file of tabularFiles) {
    const result = await readContactExport(file, columnFields);

    if (!result) {
      continue;
    }

    exportCount += 1;
    records.push(...result.records);
    exportSummaries.push({ name: file.name, records: result.records.length });
    rejectedValueCount += result.rejectedValueCount;
    unknownColumns.push(
      ...result.unknownColumns.map((column) => `${column} (${file.name})`),
    );
    console.log(`${file.name}: записей ${result.records.length}`);
  }

  const { contacts, recordsWithoutIdentity } = mergeContacts(records);
  const tablePath = await writeContacts(contacts, out);
  const reportData = {
    exportsRead: exportCount,
    recordsRead: records.length,
    uniqueContacts: contacts.length,
    rejectedValues: rejectedValueCount,
    recordsWithoutIdentity,
    exports: exportSummaries,
    columnsWithoutMapping: unknownColumns,
  };
  const reportText = [
    `Из ${exportCount} выгрузок прочитано ${records.length} записей, после склейки осталось ${contacts.length} контактов.`,
    "",
    ...exportSummaries.map(({ name, records: recordCount }) => `  ${name}: записей ${recordCount}`),
    "",
    `Отбраковано значений: ${rejectedValueCount}, записей без телефона и почты: ${recordsWithoutIdentity}`,
    ...(unknownColumns.length > 0
      ? ["", `Колонки без соответствия: ${unknownColumns.join(", ")}`]
      : []),
  ].join("\n");
  const reportPaths = await writeReports({ out, text: reportText, data: reportData });

  console.log(`Выгрузок прочитано: ${exportCount}, записей: ${records.length}`);
  console.log(`Уникальных контактов: ${contacts.length}`);
  console.log(
    `Отбраковано значений: ${rejectedValueCount}, записей без телефона и почты: ${recordsWithoutIdentity}`,
  );

  if (unknownColumns.length > 0) {
    console.log(`Колонки без соответствия: ${unknownColumns.join(", ")}`);
  }

  console.log(`Таблица: ${tablePath}`);
  console.log(`Отчёт: ${reportPaths.textPath}`);
  console.log(`Отчёт для программ: ${reportPaths.jsonPath}`);

  return contacts;
};
