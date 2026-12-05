import 'package:flutter/material.dart';

import '../../data/models/app_update_config.dart';
import '../brand/brand_config.dart';
import '../services/app_update_service.dart';
import '../theme/app_colors.dart';

/// Reusable DharRide App Update popup supporting both Mandatory and Optional states.
///
/// - **Mandatory**: Displays DharRide logo, "New Update Available" heading,
///   description, latest version, What's New notes, and yellow Update Now button.
///   No Later or Close button is shown.
/// - **Optional**: Includes both the yellow Update Now button and a Later button
///   allowing the user to dismiss.
class AppUpdateDialog extends StatelessWidget {
  final AppUpdateConfig config;
  final AppUpdateType effectiveType;
  final VoidCallback onUpdateNow;
  final VoidCallback? onLater;

  const AppUpdateDialog({
    super.key,
    required this.config,
    required this.effectiveType,
    required this.onUpdateNow,
    this.onLater,
  });

  bool get _isMandatory => effectiveType == AppUpdateType.mandatory;

  /// Shows the update dialog with dismissal rules matching [effectiveType].
  static Future<bool?> show(
    BuildContext context, {
    required AppUpdateConfig config,
    AppUpdateType? effectiveType,
    required AppUpdateService updateService,
  }) {
    final resolvedType = effectiveType ?? config.updateType;
    final isMandatory = resolvedType == AppUpdateType.mandatory;

    return showDialog<bool>(
      context: context,
      barrierDismissible: !isMandatory,
      builder: (dialogContext) => AppUpdateDialog(
        config: config,
        effectiveType: resolvedType,
        onUpdateNow: () async {
          final status = await updateService.triggerGooglePlayUpdate(config);
          if (!dialogContext.mounted) return;
          if (status == PlayUpdateTriggerStatus.integrationPending) {
            ScaffoldMessenger.of(dialogContext).showSnackBar(
              const SnackBar(
                content: Text(
                  'Google Play In-App Update integration is pending. Play Store update flow will launch here once configured.',
                ),
                behavior: SnackBarBehavior.floating,
                duration: Duration(seconds: 3),
              ),
            );
            // In frontend preview mode, close after showing the notice so the
            // tester is not trapped in a mandatory preview dialog.
            if (config.isPreview) {
              Navigator.of(dialogContext).pop(true);
            }
          }
        },
        onLater: isMandatory
            ? null
            : () => Navigator.of(dialogContext).pop(false),
      ),
    );
  }

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);
    final isDark = theme.brightness == Brightness.dark;
    final surfaceColor = theme.colorScheme.surface;
    final onSurfaceColor = theme.colorScheme.onSurface;
    final secondaryTextColor =
        isDark ? AppColors.darkTextSecondary : BrandConfig.textSecondary;
    final cardBgColor =
        isDark ? AppColors.darkSurfaceElevated : BrandConfig.surfaceLight;
    final borderColor = isDark ? AppColors.darkBorder : BrandConfig.cardBorder;

    final headingText = _isMandatory
        ? 'New Update Available'
        : (config.title.isNotEmpty ? config.title : 'New Update Available');

    return PopScope(
      // Real mandatory updates cannot be bypassed with the system back button.
      // Controlled UI previews allow back-navigation so testers aren't blocked.
      canPop: !_isMandatory || config.isPreview,
      child: Dialog(
        backgroundColor: surfaceColor,
        surfaceTintColor: Colors.transparent,
        shape: RoundedRectangleBorder(
          borderRadius: BorderRadius.circular(24),
        ),
        insetPadding: const EdgeInsets.symmetric(horizontal: 24, vertical: 24),
        child: Padding(
          padding: const EdgeInsets.fromLTRB(22, 24, 22, 20),
          child: SingleChildScrollView(
            child: Column(
              mainAxisSize: MainAxisSize.min,
              children: [
                // DharRide Brand Logo
                Container(
                  width: 68,
                  height: 68,
                  decoration: BoxDecoration(
                    color: BrandConfig.accentYellowLight,
                    borderRadius: BorderRadius.circular(18),
                    border: Border.all(
                      color: BrandConfig.accentYellow,
                      width: 1.5,
                    ),
                  ),
                  padding: const EdgeInsets.all(10),
                  child: Image.asset(
                    BrandConfig.appBrandLogoAsset,
                    fit: BoxFit.contain,
                    errorBuilder: (_, _, _) => const Icon(
                      Icons.system_update_rounded,
                      color: BrandConfig.textPrimaryBlack,
                      size: 34,
                    ),
                  ),
                ),

                const SizedBox(height: 14),

                if (config.isPreview) ...[
                  Container(
                    padding: const EdgeInsets.symmetric(
                      horizontal: 10,
                      vertical: 3,
                    ),
                    decoration: BoxDecoration(
                      color: BrandConfig.surfaceLight,
                      borderRadius: BorderRadius.circular(20),
                      border: Border.all(color: BrandConfig.cardBorder),
                    ),
                    child: Text(
                      _isMandatory ? 'PREVIEW • MANDATORY' : 'PREVIEW • OPTIONAL',
                      style: const TextStyle(
                        fontSize: 10,
                        fontWeight: FontWeight.w800,
                        letterSpacing: 0.6,
                        color: BrandConfig.textSecondary,
                      ),
                    ),
                  ),
                  const SizedBox(height: 10),
                ],

                // Heading
                Text(
                  headingText,
                  textAlign: TextAlign.center,
                  style: TextStyle(
                    fontSize: 20,
                    fontWeight: FontWeight.w900,
                    color: onSurfaceColor,
                  ),
                ),

                const SizedBox(height: 8),

                // Latest Version Badge
                Container(
                  padding: const EdgeInsets.symmetric(
                    horizontal: 12,
                    vertical: 4,
                  ),
                  decoration: BoxDecoration(
                    color: BrandConfig.accentYellow.withValues(alpha: 0.2),
                    borderRadius: BorderRadius.circular(20),
                  ),
                  child: Text(
                    'Version ${config.latestVersionName} (Build ${config.latestVersionCode})',
                    style: TextStyle(
                      fontSize: 12,
                      fontWeight: FontWeight.w700,
                      color: onSurfaceColor,
                    ),
                  ),
                ),

                if (config.description.isNotEmpty) ...[
                  const SizedBox(height: 14),
                  Text(
                    config.description,
                    textAlign: TextAlign.center,
                    style: TextStyle(
                      fontSize: 13.5,
                      height: 1.45,
                      color: secondaryTextColor,
                    ),
                  ),
                ],

                if (config.releaseNotes.isNotEmpty) ...[
                  const SizedBox(height: 16),
                  Container(
                    width: double.infinity,
                    padding: const EdgeInsets.all(14),
                    decoration: BoxDecoration(
                      color: cardBgColor,
                      borderRadius: BorderRadius.circular(14),
                      border: Border.all(color: borderColor),
                    ),
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        Text(
                          "What's New",
                          style: TextStyle(
                            fontSize: 12,
                            fontWeight: FontWeight.w800,
                            color: onSurfaceColor,
                          ),
                        ),
                        const SizedBox(height: 6),
                        Text(
                          config.releaseNotes,
                          style: TextStyle(
                            fontSize: 12.5,
                            height: 1.45,
                            color: secondaryTextColor,
                          ),
                        ),
                      ],
                    ),
                  ),
                ],

                const SizedBox(height: 20),

                // Primary Yellow Update Now Button
                SizedBox(
                  width: double.infinity,
                  height: 48,
                  child: ElevatedButton(
                    onPressed: onUpdateNow,
                    style: ElevatedButton.styleFrom(
                      backgroundColor: BrandConfig.accentYellow,
                      foregroundColor: BrandConfig.textPrimaryBlack,
                      elevation: 0,
                      shape: RoundedRectangleBorder(
                        borderRadius: BorderRadius.circular(14),
                      ),
                    ),
                    child: const Text(
                      'Update Now',
                      style: TextStyle(
                        fontSize: 15,
                        fontWeight: FontWeight.w900,
                      ),
                    ),
                  ),
                ),

                // Later button ONLY for Optional updates
                if (!_isMandatory && onLater != null) ...[
                  const SizedBox(height: 10),
                  SizedBox(
                    width: double.infinity,
                    height: 44,
                    child: OutlinedButton(
                      onPressed: onLater,
                      style: OutlinedButton.styleFrom(
                        foregroundColor: onSurfaceColor,
                        side: BorderSide(color: borderColor),
                        shape: RoundedRectangleBorder(
                          borderRadius: BorderRadius.circular(14),
                        ),
                      ),
                      child: const Text(
                        'Later',
                        style: TextStyle(
                          fontSize: 14,
                          fontWeight: FontWeight.w700,
                        ),
                      ),
                    ),
                  ),
                ],
              ],
            ),
          ),
        ),
      ),
    );
  }
}

