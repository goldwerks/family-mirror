// Optional offline staging-test hook. It does not affect normal app startup.
let library;
export function initialize(data) { library = data.googleEntry; }
export function resolve(specifier, context, nextResolve) {
  if (specifier === 'google-auth-library') return {url: library, shortCircuit: true};
  return nextResolve(specifier, context);
}
