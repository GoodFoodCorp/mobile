/** Numéro court d'une commande : la fin de son identifiant, la même règle que sur le web. */
export function orderNumber(id: string): string {
  return `#${id.slice(-6).toUpperCase()}`;
}
