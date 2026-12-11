import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../core/brand/brand_config.dart';
import '../../core/theme/app_colors.dart';
import '../../core/widgets/responsive_container.dart';
import '../../data/session/session_manager.dart';

class LegalPoliciesScreen extends ConsumerWidget {
  const LegalPoliciesScreen({super.key});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final isMr = ref.watch(stringsProvider).isMr;

    return DefaultTabController(
      length: 2,
      child: ResponsiveContainer(
        appBar: AppBar(
          title: Text(isMr ? 'गोपनीयता व अटी' : 'Privacy Policy & Terms'),
          bottom: TabBar(
            labelColor: context.isDarkMode
                ? BrandConfig.accentYellow
                : BrandConfig.textPrimaryBlack,
            unselectedLabelColor: context.textSecondaryAdaptive,
            indicatorColor: BrandConfig.accentYellow,
            tabs: [
              Tab(text: isMr ? 'गोपनीयता धोरण' : 'Privacy Policy'),
              Tab(text: isMr ? 'नियम आणि अटी' : 'Terms & Conditions'),
            ],
          ),
        ),
        child: TabBarView(
          children: [
            _buildPolicyScroll(
              context: context,
              sections: isMr
                  ? const [
                      (
                        '१. माहिती संकलन आणि वापर',
                        'DharRide प्रवासासाठी तुमचे नाव, मोबाईल क्रमांक आणि धाराशिव शहरातील पिकअप/ड्रॉप लोकेशन वापरते.'
                      ),
                      (
                        '२. चालक KYC आणि मास्क केलेले आधार',
                        'चालकांचे ड्रायव्हिंग लायसन्स, आरसी बुक व मास्क केलेले आधार कार्ड फक्त सुरक्षित पडताळणीसाठी वापरले जातात.'
                      ),
                      (
                        '३. लोकेशन आणि कॉल गोपनीयता',
                        'GPS लोकेशन फक्त चालू प्रवासादरम्यान जवळचे चालक शोधण्यासाठी आणि मार्ग दाखवण्यासाठी वापरले जाते.'
                      ),
                    ]
                  : const [
                      (
                        '1. Data Collection & Purpose',
                        'DharRide collects your name, mobile number, and Dharashiv pickup/drop locations solely to coordinate auto-rickshaw rides.'
                      ),
                      (
                        '2. Driver KYC & Masked Aadhaar Policy',
                        'Driver documents (Driving Licence, RC Book, and Masked Aadhaar) are used exclusively for safety verification by authorized DharRide Admins.'
                      ),
                      (
                        '3. Location & Communication Privacy',
                        'GPS coordinates are used only to match nearby auto-rickshaws and display active trip routes. Phone details are shared only between matched riders and drivers.'
                      ),
                    ],
            ),
            _buildPolicyScroll(
              context: context,
              sections: isMr
                  ? const [
                      (
                        '१. ०% कमिशन व थेट पेमेंट',
                        'DharRide प्लॅटफॉर्म कोणतेही कमिशन घेत नाही. ग्राहक आणि चालक थेट रोख किंवा UPI द्वारे भाडे व्यवहार करतात.'
                      ),
                      (
                        '२. राइड नियम आणि रद्दीकरण',
                        'एका वेळी फक्त एकच सक्रिय राइड बुक करता येते. राइड रद्द करताना वैध कारण देणे बंधनकारक आहे.'
                      ),
                      (
                        '३. आचारसंहिता आणि रेटिंग',
                        'प्रवासी आणि चालकांनी परस्पर आदर राखावा. पूर्ण झालेल्या प्रवासावर दिलेली रेटिंग तपासणीसाठी जतन केली जाते.'
                      ),
                    ]
                  : const [
                      (
                        '1. 0% Commission & Direct Payment',
                        'DharRide charges zero platform commission. Fares are settled directly between the Customer and Driver via Cash or UPI.'
                      ),
                      (
                        '2. Booking & Mandatory Cancellation Reasons',
                        'Customers may hold only one active ride at a time. Both Customers and Drivers must select a valid cancellation reason before cancelling an active trip.'
                      ),
                      (
                        '3. Conduct, Ratings & Verification',
                        'All drivers must maintain valid Dharashiv permits and approved KYC documents. Submitted ride ratings and audit records cannot be silently altered.'
                      ),
                    ],
            ),
          ],
        ),
      ),
    );
  }

  Widget _buildPolicyScroll({
    required BuildContext context,
    required List<(String, String)> sections,
  }) {
    return ListView.separated(
      padding: const EdgeInsets.all(16),
      itemCount: sections.length,
      separatorBuilder: (context, index) => const SizedBox(height: 12),
      itemBuilder: (context, index) {
        final (heading, body) = sections[index];
        return Container(
          padding: const EdgeInsets.all(16),
          decoration: BoxDecoration(
            color: context.surfaceAdaptive,
            borderRadius: BorderRadius.circular(14),
            border: Border.all(color: context.borderAdaptive),
          ),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Text(
                heading,
                style: TextStyle(
                  fontWeight: FontWeight.w800,
                  fontSize: 14,
                  color: context.textPrimaryAdaptive,
                ),
              ),
              const SizedBox(height: 6),
              Text(
                body,
                style: TextStyle(
                  fontSize: 12.5,
                  height: 1.5,
                  color: context.textSecondaryAdaptive,
                ),
              ),
            ],
          ),
        );
      },
    );
  }
}

