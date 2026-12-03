import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";

const formatPath = (filePath) => filePath.split(path.sep).join("/");

export const writeReports = async ({ out, text, data }) => {
  await mkdir(out, { recursive: true });
  const textPath = path.join(out, "report.txt");
  const jsonPath = path.join(out, "report.json");

  await writeFile(textPath, `${text.trimEnd()}\n`, "utf8");
  await writeFile(jsonPath, `${JSON.stringify(data, null, 2)}\n`, "utf8");

  return {
    textPath: formatPath(textPath),
    jsonPath: formatPath(jsonPath),
  };
};