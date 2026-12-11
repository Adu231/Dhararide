import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';
import 'package:url_launcher/url_launcher.dart';

import '../../core/brand/brand_config.dart';
import '../../core/theme/app_colors.dart';
import '../../core/widgets/responsive_container.dart';
import '../../data/models/enums.dart';
import '../../data/repositories/complaint_repository.dart';
import '../../data/session/session_manager.dart';

class HelpSupportScreen extends ConsumerWidget {
  const HelpSupportScreen({super.key});

  Future<void> _callHelpline(BuildContext context, bool isMr) async {
    final cleaned = BrandConfig.supportPhone.replaceAll(RegExp(r'[^0-9+]'), '');
    final uri = Uri.parse('tel:$cleaned');
    if (await canLaunchUrl(uri)) {
      await launchUrl(uri);
    } else if (context.mounted) {
      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(
          content: Text(
            isMr
                ? 'कॉल अ‍ॅप उघडता आले नाही (${BrandConfig.supportPhone})'
                : 'Unable to open phone dialer (${BrandConfig.supportPhone})',
          ),
        ),
      );
    }
  }

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final user = ref.watch(currentUserProvider);
    final isMr = ref.watch(stringsProvider).isMr;
    final isDriver = user?.role == UserRole.driver;
    final complaints = ref.watch(complaintRepositoryProvider);
    final userComplaintsCount = user != null
        ? complaints.where((c) => c.userId == user.id).length
        : 0;

    return ResponsiveContainer(
      appBar: AppBar(
        title: Text(isMr ? 'मदत आणि साहाय्य' : 'Help & Support'),
      ),
      child: SingleChildScrollView(
        padding: const EdgeInsets.all(16),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            // Direct Dharashiv Helpline Card
            Container(
              padding: const EdgeInsets.all(16),
              decoration: BoxDecoration(
                color: context.isDarkMode
                    ? AppColors.darkSurfaceElevated
                    : BrandConfig.textPrimaryBlack,
                borderRadius: BorderRadius.circular(16),
                border: Border.all(
                  color: BrandConfig.accentYellow.withValues(alpha: 0.6),
                ),
              ),
              child: Row(
                children: [
                  Container(
                    padding: const EdgeInsets.all(12),
                    decoration: const BoxDecoration(
                      color: BrandConfig.accentYellow,
                      shape: BoxShape.circle,
                    ),
                    child: const Icon(
                      Icons.headset_mic_rounded,
                      color: BrandConfig.textPrimaryBlack,
                      size: 24,
                    ),
                  ),
                  const SizedBox(width: 14),
                  Expanded(
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        Text(
                          isDriver
                              ? (isMr
                                  ? 'धाराशिव चालक हेल्पलाइन'
                                  : 'Dharashiv Driver Helpline')
                              : (isMr
                                  ? 'धाराशिव ग्राहक हेल्पलाइन'
                                  : 'Dharashiv Customer Helpline'),
                          style: const TextStyle(
                            color: Colors.white,
                            fontWeight: FontWeight.w800,
                            fontSize: 14.5,
                          ),
                        ),
                        const SizedBox(height: 2),
                        Text(
                          BrandConfig.supportPhone,
                          style: const TextStyle(
                            color: BrandConfig.accentYellow,
                            fontWeight: FontWeight.bold,
                            fontSize: 13,
                          ),
                        ),
                      ],
                    ),
                  ),
                  ElevatedButton(
                    style: ElevatedButton.styleFrom(
                      backgroundColor: BrandConfig.accentYellow,
                      foregroundColor: BrandConfig.textPrimaryBlack,
                      elevation: 0,
                      shape: RoundedRectangleBorder(
                        borderRadius: BorderRadius.circular(10),
                      ),
                    ),
                    onPressed: () => _callHelpline(context, isMr),
                    child: Text(
                      isMr ? 'कॉल करा' : 'Call',
                      style: const TextStyle(fontWeight: FontWeight.w800),
                    ),
                  ),
                ],
              ),
            ),
            const SizedBox(height: 20),

            Text(
              isMr ? 'साहाय्य सेवा' : 'Support Options',
              style: TextStyle(
                fontWeight: FontWeight.w800,
                fontSize: 14,
                color: context.textPrimaryAdaptive,
              ),
            ),
            const SizedBox(height: 10),

            _buildMenuCard(
              context: context,
              icon: Icons.help_outline_rounded,
              title: isMr ? 'नेहमी विचारले जाणारे प्रश्न (FAQ)' : 'Frequently Asked Questions (FAQ)',
              subtitle: isMr
                  ? 'बुकिंग, ०% कमिशन भाडे, रद्दीकरण व सुरक्षा माहिती'
                  : 'Answers on booking, 0% commission fares, cancellations & safety',
              onTap: () => context.push('/support/faq'),
            ),
            const SizedBox(height: 10),
            _buildMenuCard(
              context: context,
              icon: Icons.report_problem_outlined,
              title: isMr ? 'तक्रार नोंदवा' : 'Submit Complaint',
              subtitle: isMr
                  ? 'प्रवास, भाडे किंवा चालकाबाबत तक्रार सबमिट करा'
                  : 'Lodge a formal complaint regarding a trip or service',
              onTap: () => context.push('/support/submit-complaint'),
            ),
            const SizedBox(height: 10),
            _buildMenuCard(
              context: context,
              icon: Icons.bug_report_outlined,
              title: isMr ? 'समस्या कळवा (Report an Issue)' : 'Report an Issue',
              subtitle: isMr
                  ? 'नकाशा, अ‍ॅप किंवा पेमेंटमधील तांत्रिक अडचण कळवा'
                  : 'Report app, map pin, GPS, or technical issues',
              onTap: () => context.push('/support/report-issue'),
            ),
            const SizedBox(height: 10),
            _buildMenuCard(
              context: context,
              icon: Icons.history_edu_rounded,
              title: isMr ? 'तक्रार इतिहास आणि स्थिती' : 'Complaint History & Status',
              subtitle: isMr
                  ? 'तुमच्या तक्रारींची सद्यस्थिती पहा ($userComplaintsCount)'
                  : 'Track status & admin responses ($userComplaintsCount)',
              onTap: () => context.push('/support/complaints'),
            ),
            const SizedBox(height: 20),

            Text(
              isMr ? 'नियम आणि गोपनीयता' : 'Legal & Policies',
              style: TextStyle(
                fontWeight: FontWeight.w800,
                fontSize: 14,
                color: context.textPrimaryAdaptive,
              ),
            ),
            const SizedBox(height: 10),
            _buildMenuCard(
              context: context,
              icon: Icons.privacy_tip_outlined,
              title: isMr ? 'गोपनीयता धोरण व अटी' : 'Privacy Policy & Terms',
              subtitle: isMr
                  ? 'डेटा सुरक्षा, नियम व धाराशिव धोरण'
                  : 'Data privacy, platform rules & Dharashiv terms of service',
              onTap: () => context.push('/legal'),
            ),
          ],
        ),
      ),
    );
  }

  Widget _buildMenuCard({
    required BuildContext context,
    required IconData icon,
    required String title,
    required String subtitle,
    required VoidCallback onTap,
  }) {
    return InkWell(
      onTap: onTap,
      borderRadius: BorderRadius.circular(14),
      child: Container(
        padding: const EdgeInsets.all(14),
        decoration: BoxDecoration(
          color: context.surfaceAdaptive,
          borderRadius: BorderRadius.circular(14),
          border: Border.all(color: context.borderAdaptive),
        ),
        child: Row(
          children: [
            Container(
              padding: const EdgeInsets.all(10),
              decoration: BoxDecoration(
                color: BrandConfig.accentYellow
                    .withValues(alpha: context.isDarkMode ? 0.18 : 0.22),
                borderRadius: BorderRadius.circular(10),
              ),
              child: Icon(
                icon,
                size: 20,
                color: context.isDarkMode
                    ? BrandConfig.accentYellow
                    : BrandConfig.textPrimaryBlack,
              ),
            ),
            const SizedBox(width: 12),
            Expanded(
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Text(
                    title,
                    style: TextStyle(
                      fontWeight: FontWeight.w700,
                      fontSize: 13.5,
                      color: context.textPrimaryAdaptive,
                    ),
                  ),
                  const SizedBox(height: 2),
                  Text(
                    subtitle,
                    style: TextStyle(
                      fontSize: 11.5,
                      color: context.textSecondaryAdaptive,
                    ),
                  ),
                ],
              ),
            ),
            Icon(
              Icons.chevron_right_rounded,
              color: context.textMutedAdaptive,
            ),
          ],
        ),
      ),
    );
  }
}

