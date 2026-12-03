import { readFile } from "node:fs/promises";

import { collectFiles, parseTable } from "./files.js";

const columnMap = {
  имя: ["имя", "фио", "name"],
  телефон: ["телефон", "моб. телефон", "phone"],
  почта: ["почта", "e-mail", "email"],
};
const EMPTY_VALUES = ["-", "—", "n/a", "null"];
const DIGITS = "0123456789";

const normalizeColumn = (column) => column.trim().toLowerCase();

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

export const runContacts = async ({ directory }) => {
  const files = await collectFiles(directory);
  const tabularFiles = files
    .filter((file) => file.type === "табличный документ" && file.size > 0)
    .sort((first, second) => first.path.localeCompare(second.path));
  const columnFields = getColumnFields();
  const records = [];
  const unknownColumns = [];
  let exportCount = 0;
  let rejectedValueCount = 0;

  for (const file of tabularFiles) {
    const result = await readContactExport(file, columnFields);

    if (!result) {
      continue;
    }

    exportCount += 1;
    records.push(...result.records);
    rejectedValueCount += result.rejectedValueCount;
    unknownColumns.push(
      ...result.unknownColumns.map((column) => `${column} (${file.name})`),
    );
    console.log(`${file.name}: записей ${result.records.length}`);
  }

  console.log(`Выгрузок прочитано: ${exportCount}, записей: ${records.length}`);
  console.log(`Отбраковано значений: ${rejectedValueCount}`);

  if (unknownColumns.length > 0) {
    console.log(`Колонки без соответствия: ${unknownColumns.join(", ")}`);
  }

  return records;
};
