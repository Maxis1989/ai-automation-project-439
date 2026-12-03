import { processFiles } from './src/files.js';
import { processContacts } from './src/contacts.js';

const commands = {
  files: processFiles,
  contacts: processContacts,
};

export const run = (commandName, inputDir = 'company-files', outputDir = 'out') => {
  const command = commands[commandName];

  if (!command) {
    throw new Error(`Unknown command: ${commandName}`);
  }

  command(inputDir, outputDir);
};
