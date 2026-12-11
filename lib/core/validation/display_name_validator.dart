import '../localization/app_strings.dart';

/// Shared modular validator and normalizer for Customer & Driver display names.
class DisplayNameValidator {
  static const int minLength = 2;
  static const int maxLength = 50;

  static final RegExp _disallowedCharsPattern = RegExp(
    r"[^\p{L}\p{M} .'-]",
    unicode: true,
  );
  static final RegExp _letterPattern = RegExp(r'\p{L}', unicode: true);

  /// Trims leading/trailing spaces and collapses repeated internal whitespace.
  static String normalize(String raw) {
    return raw.trim().replaceAll(RegExp(r'\s+'), ' ');
  }

  /// Validates the normalized name and returns a localized error message or null.
  static String? validate(String? raw, {required AppStrings strings}) {
    final normalized = normalize(raw ?? '');
    if (normalized.isEmpty) {
      return strings.nameRequiredError;
    }
    if (normalized.length > maxLength) {
      return strings.nameTooLongError;
    }
    if (_disallowedCharsPattern.hasMatch(normalized)) {
      return strings.nameInvalidError;
    }
    final letterCount = _letterPattern.allMatches(normalized).length;
    if (letterCount < minLength) {
      return strings.nameTooShortError;
    }
    return null;
  }
}

