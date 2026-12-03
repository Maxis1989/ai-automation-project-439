import { runFiles } from "./src/files.js";
import { runContacts } from "./src/contacts.js";

const commands = {
  files: runFiles,
  contacts: runContacts,
};

export const run = async ({ command, directory, out }) => {
  const handler = commands[command];

  if (!handler) {
    throw new Error(`Неизвестная команда: ${command}`);
  }

  await handler({ directory, out });
};
