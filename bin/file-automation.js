#!/usr/bin/env node

import { existsSync } from "node:fs";
import { URL } from "node:url";

import { parseArgs } from "node:util";

// Файл каркаса, его не меняйте. Ваш код живёт в index.js и src/.
//
// Каркас командной строки готов сразу. Пока в корне проекта нет index.js с функцией
// run({ command, directory, out }), команды только показывают, что аргументы разобраны.
// Наличие файла проверяется заранее: ошибка внутри вашего index.js доходит до вас как есть.
const entry = new URL("../index.js", import.meta.url);

const placeholder = ({ command, directory, out }) => {
  console.log(`Команда ${command}, папка ${directory}, результат в ${out}`);
  console.log("Каркас работает. Логику команд подключит index.js с функцией run.");
};

const { run } = existsSync(entry) ? await import(entry) : { run: placeholder };

const help = `Usage: file-automation [options] [command]

Автоматизация разбора файлов компании

Options:
  -V, --version               output the version number
  -h, --help                  display help for command

Commands:
  files [options] <папка>     собрать реестр документов папки
  contacts [options] <папка>  собрать чистую таблицу контактов
  help [command]              display help for command`;

const commands = ["files", "contacts"];

const parseCommand = () => {
  const { values, positionals } = parseArgs({
    allowPositionals: true,
    options: {
      out: { type: "string", short: "o", default: "./out" },
      help: { type: "boolean", short: "h" },
      version: { type: "boolean", short: "V" },
    },
  });
  const [command, directory] = positionals;
  const topic = command === "help" ? directory : command;
  if (values.version) {
    console.log("1.0.0");
  } else if (process.argv.length === 2 || values.help || command === "help") {
    if (topic && !commands.includes(topic)) throw new Error(help);
    console.log(topic ? `Usage: file-automation ${topic} [-o, --out <папка>] <папка>` : help);
  } else if (!commands.includes(command)) {
    throw new Error(help);
  } else if (positionals.length !== 2) {
    throw new Error(`Команда ${command} принимает один аргумент — папку с файлами.`);
  } else {
    return { command, directory, out: values.out };
  }
  return undefined;
};

let args;
try {
  args = parseCommand();
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}

if (args) await run(args);
