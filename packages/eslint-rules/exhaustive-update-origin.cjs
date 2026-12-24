/**
 * ESLint rule: exhaustive-update-origin
 *
 * Enforces that doc.on('update', ...) handlers type the origin parameter
 * as UpdateOrigin (not unknown, any, string, or untyped).
 *
 * This ensures that when a new origin is added to the UpdateOrigin union,
 * TypeScript will flag any handler that doesn't account for it.
 */

/** @type {import('eslint').Rule.RuleModule} */
module.exports = {
  meta: {
    type: 'problem',
    docs: {
      description:
        "Enforce that doc.on('update') handlers type origin as UpdateOrigin",
      recommended: true,
    },
    messages: {
      useUpdateOriginType:
        "The 'origin' parameter in doc.on('update') handler must be typed as UpdateOrigin. " +
        'This ensures exhaustive handling when new origins are added. ' +
        "Change 'origin: {{ currentType }}' to 'origin: UpdateOrigin'.",
    },
    schema: [],
  },

  create(context) {
    return {
      // Match: *.on('update', callback)
      CallExpression(node) {
        // Check it's a .on() call
        if (
          node.callee.type !== 'MemberExpression' ||
          node.callee.property.type !== 'Identifier' ||
          node.callee.property.name !== 'on'
        ) {
          return;
        }

        // Check first argument is the string 'update'
        if (
          node.arguments.length < 2 ||
          node.arguments[0].type !== 'Literal' ||
          node.arguments[0].value !== 'update'
        ) {
          return;
        }

        // Get the callback (second argument)
        const callback = node.arguments[1];

        // Only check inline functions (arrow or regular)
        if (
          callback.type !== 'ArrowFunctionExpression' &&
          callback.type !== 'FunctionExpression'
        ) {
          return;
        }

        // Check if callback has a second parameter (origin)
        if (callback.params.length < 2) {
          return; // No origin param — that's fine
        }

        const originParam = callback.params[1];

        // Get the type annotation text
        let typeText = null;
        if (originParam.typeAnnotation && originParam.typeAnnotation.typeAnnotation) {
          const typeNode = originParam.typeAnnotation.typeAnnotation;
          typeText = context.sourceCode.getText(typeNode);
        }

        // Check if the type is UpdateOrigin
        if (typeText === 'UpdateOrigin') {
          return; // Correct type
        }

        // Report the issue
        context.report({
          node: originParam,
          messageId: 'useUpdateOriginType',
          data: {
            currentType: typeText || 'untyped',
          },
        });
      },
    };
  },
};
