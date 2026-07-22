/**
 * Construit une invocation npm portable.
 *
 * Sous Windows, npm est distribué principalement sous forme de npm.cmd.
 * Un fichier .cmd n'est pas un exécutable natif : il doit être lancé via
 * cmd.exe. Cette fonction centralise ce comportement pour éviter spawn EINVAL.
 */
export function createNpmInvocation(args, options = {}) {
  const targetPlatform = options.platform ?? process.platform;
  if (targetPlatform !== "win32") {
    return {
      command: "npm",
      args: [...args],
      display: `npm ${args.join(" ")}`
    };
  }

  const comspec = options.comspec || process.env.ComSpec || process.env.COMSPEC || "cmd.exe";
  const commandLine = ["call", "npm.cmd", ...args]
    .map(quoteCmdArgument)
    .join(" ");

  return {
    command: comspec,
    args: ["/d", "/s", "/c", commandLine],
    display: `npm ${args.join(" ")}`
  };
}

/**
 * Les arguments npm utilisés par le projet sont normalement simples. Cette
 * protection couvre également les chemins ou valeurs contenant des espaces.
 */
export function quoteCmdArgument(value) {
  const text = String(value);
  if (/^[A-Za-z0-9_./:@=+,\-]+$/.test(text)) return text;
  return `"${text.replace(/"/g, '""')}"`;
}
