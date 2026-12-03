import { readdir, stat } from "node:fs/promises";
import path from "node:path";

const collectFiles = async (directory) => {
  const entries = await readdir(directory, { withFileTypes: true });
  const files = entries.filter((entry) => entry.isFile());

  return Promise.all(
    files.map(async (file) => {
      const filePath = path.join(directory, file.name);
      const fileStats = await stat(filePath);

      return {
        path: filePath,
        name: file.name,
        extension: path.extname(file.name),
        size: fileStats.size,
      };
    }),
  );
};

export const runFiles = async ({ directory }) => {
  const files = await collectFiles(directory);
  console.log(`Файлов найдено: ${files.length}`);
};
