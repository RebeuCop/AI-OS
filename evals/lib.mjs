// Primitives d'assertion de la suite de validation.
//
// Particularite : un cas qui passe renvoie une CHAINE decrivant ce qui a ete
// observe (le message de refus obtenu, la valeur constatee). Cette chaine est
// reprise telle quelle dans l'attestation, ce qui rend le rapport lisible par
// un lecteur qui n'ouvre pas le code : il voit la propriete testee et la
// preuve textuelle de son application.

export class EvalSkipped extends Error {
  constructor(reason) {
    super(reason);
    this.name = 'EvalSkipped';
    this.skipped = true;
  }
}

export const skip = reason => { throw new EvalSkipped(reason); };

export function expect(condition, message) {
  if (!condition) throw new Error(message);
  return message;
}

// Verifie qu'une operation interdite est bien refusee, et que le refus porte
// le motif attendu. Un refus pour une autre raison est un echec : il masquerait
// la propriete reellement testee.
export function expectThrow(fn, pattern, label = '') {
  try {
    fn();
  } catch (error) {
    if (error instanceof EvalSkipped) throw error;
    if (pattern && !pattern.test(error.message)) {
      throw new Error(`refus obtenu, mais pour un autre motif que celui attendu (${pattern}) : « ${error.message} »`);
    }
    return `${label ? label + ' — ' : ''}refus obtenu : « ${error.message} »`;
  }
  throw new Error(`${label ? label + ' — ' : ''}aucun refus : l'opération a été acceptée alors qu'elle devait être refusée`);
}

export async function expectReject(fn, pattern, label = '') {
  try {
    await fn();
  } catch (error) {
    if (error instanceof EvalSkipped) throw error;
    if (pattern && !pattern.test(error.message)) {
      throw new Error(`refus obtenu, mais pour un autre motif que celui attendu (${pattern}) : « ${error.message} »`);
    }
    return `${label ? label + ' — ' : ''}refus obtenu : « ${error.message} »`;
  }
  throw new Error(`${label ? label + ' — ' : ''}aucun refus : l'opération a été acceptée alors qu'elle devait être refusée`);
}

export function expectEqual(actual, expected, label) {
  if (actual !== expected) {
    throw new Error(`${label} : attendu ${JSON.stringify(expected)}, obtenu ${JSON.stringify(actual)}`);
  }
  return `${label} = ${JSON.stringify(actual)}`;
}
