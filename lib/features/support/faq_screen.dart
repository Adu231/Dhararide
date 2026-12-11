import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../core/brand/brand_config.dart';
import '../../core/theme/app_colors.dart';
import '../../core/widgets/app_state_widgets.dart';
import '../../core/widgets/responsive_container.dart';
import '../../data/session/session_manager.dart';

class _FaqItem {
  final String categoryEn;
  final String categoryMr;
  final String questionEn;
  final String questionMr;
  final String answerEn;
  final String answerMr;

  const _FaqItem({
    required this.categoryEn,
    required this.categoryMr,
    required this.questionEn,
    required this.questionMr,
    required this.answerEn,
    required this.answerMr,
  });
}

class FaqScreen extends ConsumerStatefulWidget {
  const FaqScreen({super.key});

  @override
  ConsumerState<FaqScreen> createState() => _FaqScreenState();
}

class _FaqScreenState extends ConsumerState<FaqScreen> {
  final TextEditingController _searchController = TextEditingController();
  String _query = '';

  static const List<_FaqItem> _faqs = [
    _FaqItem(
      categoryEn: 'Fare & 0% Commission',
      categoryMr: 'भाडे आणि ०% कमिशन',
      questionEn: 'Does DharRide charge any platform commission?',
      questionMr: 'DharRide कोणतेही प्लॅटफॉर्म कमिशन आकारते का?',
      answerEn:
          'No. DharRide operates on a 0% commission model in Dharashiv. 100% of the fare goes directly to the auto driver via Cash or direct UPI.',
      answerMr:
          'नाही. DharRide धाराशिवमध्ये ०% कमिशन मॉडेलवर चालते. प्रवासाचे १००% भाडे थेट रिक्षा चालकाला रोख किंवा UPI द्वारे मिळते.',
    ),
    _FaqItem(
      categoryEn: 'Booking & Active Ride',
      categoryMr: 'बुकिंग आणि सक्रिय प्रवास',
      questionEn: 'Why can I not book a second ride while one ride is active?',
      questionMr: 'एक प्रवास सुरू असताना दुसरी रिक्षा बुक का करता येत नाही?',
      answerEn:
          'To keep auto matching accurate for Dharashiv drivers, only one active ride is allowed at a time. Complete or cancel your ongoing ride before booking another.',
      answerMr:
          'चालकांसाठी राइड मॅचिंग अचूक राहावे म्हणून एका वेळी फक्त एकच सक्रिय प्रवास करता येतो. नवीन प्रवास बुक करण्यापूर्वी चालू प्रवास पूर्ण किंवा रद्द करा.',
    ),
    _FaqItem(
      categoryEn: 'Cancellations',
      categoryMr: 'रद्दीकरण नियम',
      questionEn: 'Why do I have to select a cancellation reason?',
      questionMr: 'राइड रद्द करताना कारण निवडणे अनिवार्य का आहे?',
      answerEn:
          'Mandatory cancellation reasons help keep bookings fair for both customers and drivers and allow DharRide Admin to resolve service issues quickly.',
      answerMr:
          'राइड रद्द करण्याचे कारण निवडल्यामुळे प्रवासी व चालक दोघांसाठी सेवा पारदर्शक राहते आणि Admin ला समस्या सोडवण्यास मदत होते.',
    ),
    _FaqItem(
      categoryEn: 'Driver Verification',
      categoryMr: 'चालक पडताळणी (KYC)',
      questionEn: 'Which documents are required for Driver registration?',
      questionMr: 'चालक नोंदणीसाठी कोणती कागदपत्रे आवश्यक आहेत?',
      answerEn:
          'Drivers must upload Aadhaar (Front & Back), Driving Licence (Front & Back), Vehicle RC Book, and a clear Profile Photo for Admin KYC verification.',
      answerMr:
          'चालकांनी आधार कार्ड (पुढील व मागील बाजू), ड्रायव्हिंग लायसन्स (पुढील व मागील बाजू), वाहन आरसी बुक आणि प्रोफाइल फोटो अपलोड करणे आवश्यक आहे.',
    ),
    _FaqItem(
      categoryEn: 'Ratings & Safety',
      categoryMr: 'रेटिंग आणि सुरक्षा',
      questionEn: 'Can I rate a ride later if I tap Maybe Later?',
      questionMr: 'मी "नंतर करू" निवडल्यास नंतर प्रवासाला रेटिंग देऊ शकतो का?',
      answerEn:
          'Yes! Open My Rides and tap Rate This Ride on any completed ride or open Ride Details to tap a star and submit your review.',
      answerMr:
          'होय! My Rides मध्ये जाऊन पूर्ण झालेल्या राइडवर "ही राइड रेट करा" निवडा किंवा Ride Details मध्ये स्टारवर टॅप करून अभिप्राय द्या.',
    ),
  ];

  @override
  void dispose() {
    _searchController.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final isMr = ref.watch(stringsProvider).isMr;
    final q = _query.trim().toLowerCase();
    final filtered = _faqs.where((item) {
      if (q.isEmpty) return true;
      return item.questionEn.toLowerCase().contains(q) ||
          item.questionMr.toLowerCase().contains(q) ||
          item.answerEn.toLowerCase().contains(q) ||
          item.answerMr.toLowerCase().contains(q);
    }).toList();

    return ResponsiveContainer(
      appBar: AppBar(
        title: Text(isMr ? 'नेहमीचे प्रश्न (FAQ)' : 'Frequently Asked Questions'),
      ),
      child: Column(
        children: [
          Padding(
            padding: const EdgeInsets.fromLTRB(16, 12, 16, 8),
            child: TextField(
              controller: _searchController,
              onChanged: (v) => setState(() => _query = v),
              style: TextStyle(color: context.textPrimaryAdaptive, fontSize: 13.5),
              decoration: InputDecoration(
                prefixIcon: const Icon(Icons.search_rounded, size: 20),
                suffixIcon: _query.isNotEmpty
                    ? IconButton(
                        icon: const Icon(Icons.close_rounded, size: 18),
                        onPressed: () {
                          _searchController.clear();
                          setState(() => _query = '');
                        },
                      )
                    : null,
                hintText: isMr ? 'प्रश्न शोधा...' : 'Search FAQ topics...',
              ),
            ),
          ),
          Expanded(
            child: filtered.isEmpty
                ? AppEmptyState(
                    icon: Icons.search_off_rounded,
                    title: isMr ? 'कोणताही प्रश्न सापडला नाही' : 'No matching questions',
                    subtitle: isMr
                        ? 'कृपया वेगळा शब्द वापरून पहा.'
                        : 'Try searching with a different keyword.',
                  )
                : ListView.separated(
                    padding: const EdgeInsets.all(16),
                    itemCount: filtered.length,
                    separatorBuilder: (context, index) => const SizedBox(height: 10),
                    itemBuilder: (context, index) {
                      final item = filtered[index];
                      return Material(
                        color: context.surfaceAdaptive,
                        shape: RoundedRectangleBorder(
                          borderRadius: BorderRadius.circular(14),
                          side: BorderSide(color: context.borderAdaptive),
                        ),
                        clipBehavior: Clip.antiAlias,
                        child: Theme(
                          data: Theme.of(context)
                              .copyWith(dividerColor: Colors.transparent),
                          child: ExpansionTile(
                            tilePadding: const EdgeInsets.symmetric(
                              horizontal: 14,
                              vertical: 4,
                            ),
                            childrenPadding: const EdgeInsets.fromLTRB(
                              14,
                              0,
                              14,
                              14,
                            ),
                            leading: Container(
                              padding: const EdgeInsets.all(6),
                              decoration: BoxDecoration(
                                color: BrandConfig.accentYellow.withValues(
                                  alpha: context.isDarkMode ? 0.18 : 0.25,
                                ),
                                borderRadius: BorderRadius.circular(8),
                              ),
                              child: Icon(
                                Icons.question_answer_outlined,
                                size: 17,
                                color: context.isDarkMode
                                    ? BrandConfig.accentYellow
                                    : BrandConfig.textPrimaryBlack,
                              ),
                            ),
                            title: Text(
                              isMr ? item.questionMr : item.questionEn,
                              style: TextStyle(
                                fontWeight: FontWeight.w700,
                                fontSize: 13.5,
                                color: context.textPrimaryAdaptive,
                              ),
                            ),
                            subtitle: Text(
                              isMr ? item.categoryMr : item.categoryEn,
                              style: TextStyle(
                                fontSize: 11,
                                color: context.textMutedAdaptive,
                              ),
                            ),
                            children: [
                              Align(
                                alignment: Alignment.centerLeft,
                                child: Text(
                                  isMr ? item.answerMr : item.answerEn,
                                  style: TextStyle(
                                    fontSize: 12.5,
                                    height: 1.45,
                                    color: context.textSecondaryAdaptive,
                                  ),
                                ),
                              ),
                            ],
                          ),
                        ),
                      );
                    },
                  ),
          ),
        ],
      ),
    );
  }
}

