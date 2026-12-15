/**
 * Typowane błędy domenowe i rejestrowe warstwy core/.
 */

export class GameCoreError extends Error {
  constructor(message: string) {
    super(message);
    this.name = new.target.name;
  }
}

export class DuplicateRegistryIdError extends GameCoreError {
  constructor(
    public readonly registryName: string,
    public readonly entryId: string,
  ) {
    super(`Duplikat ID "${entryId}" w rejestrze "${registryName}".`);
  }
}

export class InvalidRegistryPrefixError extends GameCoreError {
  constructor(
    public readonly registryName: string,
    public readonly entryId: string,
    public readonly expectedPrefix: string,
  ) {
    super(
      `Nieprawidłowy prefiks ID "${entryId}" w rejestrze "${registryName}" (oczekiwano "${expectedPrefix}").`,
    );
  }
}

export class FrozenRegistryError extends GameCoreError {
  constructor(public readonly registryName: string) {
    super(`Rejestr "${registryName}" jest zamrożony i nie przyjmuje nowych wpisów.`);
  }
}

export class UnknownRegistryIdError extends GameCoreError {
  constructor(
    public readonly registryName: string,
    public readonly entryId: string,
  ) {
    super(`Nieznane ID "${entryId}" w rejestrze "${registryName}".`);
  }
}

export class InvalidActionError extends GameCoreError {
  constructor(
    public readonly code: string,
    message: string,
  ) {
    super(message);
  }
}

export class UnsupportedSaveVersionError extends GameCoreError {
  constructor(
    public readonly foundVersion: number,
    public readonly maxSupportedVersion: number,
  ) {
    super(
      `Nieobsługiwana wersja zapisu (${foundVersion}); maksymalna wspierana wersja to ${maxSupportedVersion}.`,
    );
  }
}
