/**
 * Flags `number`-typed fields whose name looks like money (amount, total, price, debit, credit...).
 * Money must use the Money type or a decimal string.
 */
const MONEY_NAME = /(amount|total|price|debit|credit|balance|montant)/i;

function keyName(key) {
  if (!key) return null;
  if (key.type === 'Identifier') return key.name;
  if (key.type === 'Literal') return String(key.value);
  return null;
}

function check(context, node) {
  const name = keyName(node.key);
  const annotation = node.typeAnnotation?.typeAnnotation;
  if (name && MONEY_NAME.test(name) && annotation?.type === 'TSNumberKeyword') {
    context.report({ node, messageId: 'useMoney', data: { name } });
  }
}

export default {
  meta: {
    type: 'problem',
    docs: { description: 'Disallow number-typed money fields' },
    messages: {
      useMoney:
        "'{{name}}' looks like money: use the Money type (or a decimal string), never number.",
    },
    schema: [],
  },
  create(context) {
    return {
      TSPropertySignature: (node) => check(context, node),
      PropertyDefinition: (node) => check(context, node),
    };
  },
};
