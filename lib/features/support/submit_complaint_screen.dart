import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';

import '../../core/brand/brand_config.dart';
import '../../core/theme/app_colors.dart';
import '../../core/widgets/custom_buttons.dart';
import '../../core/widgets/responsive_container.dart';
import '../../data/models/enums.dart';
import '../../data/models/ride_model.dart';
import '../../data/repositories/complaint_repository.dart';
import '../../data/repositories/ride_repository.dart';
import '../../data/session/session_manager.dart';

class SubmitComplaintScreen extends ConsumerStatefulWidget {
  final bool isIssueReport;

  const SubmitComplaintScreen({
    super.key,
    this.isIssueReport = false,
  });

  @override
  ConsumerState<SubmitComplaintScreen> createState() =>
      _SubmitComplaintScreenState();
}

class _SubmitComplaintScreenState extends ConsumerState<SubmitComplaintScreen> {
  final _descController = TextEditingController();
  String? _selectedCategory;
  String? _selectedRideId;
  bool _isSubmitting = false;

  @override
  void dispose() {
    _descController.dispose();
    super.dispose();
  }

  List<String> _categoriesFor(UserRole role, bool isMr) {
    if (widget.isIssueReport) {
      return isMr
          ? const [
              'नकाशा / पिन समस्या',
              'GPS लोकेशन अचूक नाही',
              'अ‍ॅप तांत्रिक अडचण',
              'UPI / पेमेंट समस्या',
              'इतर समस्या',
            ]
          : const [
              'Map / Pin Issue',
              'GPS Location Inaccuracy',
              'App Technical Bug',
              'UPI / Payment Issue',
              'Other Technical Issue',
            ];
    }

    if (role == UserRole.driver) {
      return isMr
          ? const [
              'प्रवासी वर्तणूक समस्या',
              'भाडे वाद',
              'प्रवासी अनुपस्थित / रद्द समस्या',
              'कागदपत्रे / KYC साहाय्य',
              'इतर तक्रार',
            ]
          : const [
              'Passenger Behavior Issue',
              'Fare Dispute',
              'Passenger No-Show / Cancellation',
              'Document / KYC Support',
              'Other Driver Complaint',
            ];
    }

    return isMr
        ? const [
            'जास्त भाडे आकारणी',
            'चालक विलंब / प्रतिसाद नाही',
            'चालक वर्तणूक',
            'राइड रद्द होण्याची समस्या',
            'इतर तक्रार',
          ]
        : const [
            'Fare & Billing',
            'Driver Delay / No Response',
            'Driver Conduct',
            'Ride Cancellation Concern',
            'Other Complaint',
          ];
  }

  Future<void> _submit(bool isMr) async {
    if (_isSubmitting) return;
    final category = _selectedCategory;
    final desc = _descController.text.trim();
    if (category == null || desc.length < 8) {
      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(
          content: Text(
            isMr
                ? 'कृपया श्रेणी निवडा आणि किमान ८ अक्षरांचे वर्णन लिहा.'
                : 'Please select a category and enter at least 8 characters.',
          ),
          backgroundColor: AppColors.error,
          behavior: SnackBarBehavior.floating,
        ),
      );
      return;
    }

    setState(() => _isSubmitting = true);
    await Future.delayed(const Duration(milliseconds: 350));
    if (!mounted) return;

    final user = ref.read(currentUserProvider);
    if (user == null) {
      setState(() => _isSubmitting = false);
      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(
          content: Text(
            isMr
                ? 'तक्रार नोंदवण्यासाठी कृपया लॉगिन करा.'
                : 'Please sign in to submit a complaint.',
          ),
          backgroundColor: AppColors.error,
          behavior: SnackBarBehavior.floating,
        ),
      );
      return;
    }

    final created = ref.read(complaintRepositoryProvider.notifier).submitComplaint(
          userId: user.id,
          userName: user.name,
          userRole: user.role,
          rideId: _selectedRideId,
          category: category,
          description: desc,
        );

    setState(() => _isSubmitting = false);
    ScaffoldMessenger.of(context).showSnackBar(
      SnackBar(
        content: Text(
          isMr
              ? '${created.id} स्थानिक पातळीवर नोंदवली गेली (Backend sync प्रलंबित).'
              : '${created.id} recorded locally (backend ticket sync pending).',
        ),
        backgroundColor: AppColors.success,
        behavior: SnackBarBehavior.floating,
      ),
    );
    context.pushReplacement('/support/complaints');
  }

  @override
  Widget build(BuildContext context) {
    final isMr = ref.watch(stringsProvider).isMr;
    final user = ref.watch(currentUserProvider);
    final role = user?.role ?? UserRole.customer;
    final userId = user?.id;

    final rideRepo = ref.read(rideRepositoryProvider.notifier);
    final userRides = userId == null
        ? const <RideModel>[]
        : (role == UserRole.driver
            ? rideRepo.getRidesForDriver(userId)
            : rideRepo.getRidesForCustomer(userId));
    final categories = _categoriesFor(role, isMr);
    final canSubmit = _selectedCategory != null && _descController.text.trim().length >= 8;

    return ResponsiveContainer(
      appBar: AppBar(
        title: Text(
          widget.isIssueReport
              ? (isMr ? 'समस्या कळवा' : 'Report an Issue')
              : (isMr ? 'तक्रार नोंदवा' : 'Submit Complaint'),
        ),
      ),
      child: SingleChildScrollView(
        padding: const EdgeInsets.all(16),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            // Frontend-only placeholder notice
            Container(
              padding: const EdgeInsets.all(12),
              decoration: BoxDecoration(
                color: context.isDarkMode
                    ? AppColors.darkSurfaceElevated
                    : BrandConfig.accentYellowLight,
                borderRadius: BorderRadius.circular(12),
                border: Border.all(
                  color: BrandConfig.accentYellowDark.withValues(alpha: 0.6),
                ),
              ),
              child: Row(
                children: [
                  const Icon(
                    Icons.info_outline_rounded,
                    size: 18,
                    color: BrandConfig.accentYellowDark,
                  ),
                  const SizedBox(width: 10),
                  Expanded(
                    child: Text(
                      isMr
                          ? 'सध्या ही तक्रार तुमच्या अ‍ॅपमध्ये तात्पुरती जतन होईल. सर्व्हर जोडल्यानंतर Admin ला थेट पाठवली जाईल.'
                          : 'Frontend preview: tickets are stored in local session state until backend API integration is connected.',
                      style: TextStyle(
                        fontSize: 11.5,
                        color: context.textPrimaryAdaptive,
                      ),
                    ),
                  ),
                ],
              ),
            ),
            const SizedBox(height: 18),

            Text(
              isMr ? 'श्रेणी निवडा *' : 'Select Category *',
              style: TextStyle(
                fontWeight: FontWeight.w800,
                fontSize: 13.5,
                color: context.textPrimaryAdaptive,
              ),
            ),
            const SizedBox(height: 8),
            Wrap(
              spacing: 8,
              runSpacing: 8,
              children: categories.map((cat) {
                final isSelected = _selectedCategory == cat;
                return ChoiceChip(
                  label: Text(
                    cat,
                    style: TextStyle(
                      fontSize: 12,
                      fontWeight: isSelected ? FontWeight.w800 : FontWeight.w600,
                      color: isSelected
                          ? BrandConfig.textPrimaryBlack
                          : context.textPrimaryAdaptive,
                    ),
                  ),
                  selected: isSelected,
                  selectedColor: BrandConfig.accentYellow,
                  backgroundColor: context.surfaceAdaptive,
                  side: BorderSide(
                    color: isSelected
                        ? BrandConfig.accentYellowDark
                        : context.borderAdaptive,
                  ),
                  onSelected: (_) => setState(() => _selectedCategory = cat),
                );
              }).toList(),
            ),
            const SizedBox(height: 18),

            if (userRides.isNotEmpty) ...[
              Text(
                isMr ? 'संबंधित राइड (ऐच्छिक)' : 'Related Ride (Optional)',
                style: TextStyle(
                  fontWeight: FontWeight.w800,
                  fontSize: 13.5,
                  color: context.textPrimaryAdaptive,
                ),
              ),
              const SizedBox(height: 8),
              DropdownButtonFormField<String>(
                initialValue: _selectedRideId,
                isExpanded: true,
                dropdownColor: context.surfaceAdaptive,
                decoration: InputDecoration(
                  hintText: isMr ? 'राइड निवडा (ऐच्छिक)' : 'Select Ride ID (Optional)',
                ),
                items: [
                  DropdownMenuItem<String>(
                    value: null,
                    child: Text(
                      isMr ? 'कोणतीही विशिष्ट राइड नाही' : 'No specific ride',
                      style: TextStyle(color: context.textSecondaryAdaptive),
                    ),
                  ),
                  ...userRides.map(
                    (r) => DropdownMenuItem<String>(
                      value: r.id,
                      child: Text(
                        '${r.id} • ${r.pickup.placeName}',
                        overflow: TextOverflow.ellipsis,
                        style: TextStyle(color: context.textPrimaryAdaptive),
                      ),
                    ),
                  ),
                ],
                onChanged: (val) => setState(() => _selectedRideId = val),
              ),
              const SizedBox(height: 18),
            ],

            Text(
              isMr ? 'तपशीलवार वर्णन *' : 'Detailed Description *',
              style: TextStyle(
                fontWeight: FontWeight.w800,
                fontSize: 13.5,
                color: context.textPrimaryAdaptive,
              ),
            ),
            const SizedBox(height: 8),
            TextField(
              controller: _descController,
              maxLines: 4,
              maxLength: 350,
              onChanged: (_) => setState(() {}),
              style: TextStyle(fontSize: 13.5, color: context.textPrimaryAdaptive),
              decoration: InputDecoration(
                hintText: isMr
                    ? 'कृपया समस्येचे स्पष्ट वर्णन लिहा...'
                    : 'Please describe what happened in detail...',
              ),
            ),
            const SizedBox(height: 24),

            PrimaryButton(
              text: widget.isIssueReport
                  ? (isMr ? 'समस्या पाठवा' : 'Submit Issue Report')
                  : (isMr ? 'तक्रार नोंदवा' : 'Submit Complaint'),
              icon: Icons.send_rounded,
              isLoading: _isSubmitting,
              enabled: canSubmit,
              onClick: () => _submit(isMr),
            ),
          ],
        ),
      ),
    );
  }
}

