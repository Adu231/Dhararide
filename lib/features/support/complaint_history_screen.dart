import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';

import '../../core/brand/brand_config.dart';
import '../../core/theme/app_colors.dart';
import '../../core/widgets/app_state_widgets.dart';
import '../../core/widgets/responsive_container.dart';
import '../../data/models/complaint_model.dart';
import '../../data/models/enums.dart';
import '../../data/repositories/complaint_repository.dart';
import '../../data/session/session_manager.dart';

class ComplaintHistoryScreen extends ConsumerStatefulWidget {
  const ComplaintHistoryScreen({super.key});

  @override
  ConsumerState<ComplaintHistoryScreen> createState() =>
      _ComplaintHistoryScreenState();
}

class _ComplaintHistoryScreenState
    extends ConsumerState<ComplaintHistoryScreen> {
  bool _isRefreshing = false;
  bool _simulateOfflineError = false;

  Future<void> _handleRefresh() async {
    setState(() => _isRefreshing = true);
    await Future.delayed(const Duration(milliseconds: 500));
    if (mounted) {
      setState(() {
        _isRefreshing = false;
        _simulateOfflineError = false;
      });
    }
  }

  @override
  Widget build(BuildContext context) {
    final isMr = ref.watch(stringsProvider).isMr;
    final user = ref.watch(currentUserProvider);
    final allComplaints = ref.watch(complaintRepositoryProvider);
    final myComplaints = user == null
        ? const <ComplaintModel>[]
        : allComplaints.where((c) => c.userId == user.id).toList();

    return ResponsiveContainer(
      appBar: AppBar(
        title: Text(isMr ? 'तक्रार इतिहास आणि स्थिती' : 'Complaint History'),
        actions: [
          IconButton(
            tooltip: isMr ? 'नवीन तक्रार' : 'New Complaint',
            icon: const Icon(Icons.add_circle_outline_rounded),
            onPressed: () => context.push('/support/submit-complaint'),
          ),
        ],
      ),
      child: _isRefreshing
          ? const SingleChildScrollView(child: AppSkeletonList(itemCount: 3))
          : _simulateOfflineError
              ? AppErrorRetryState(
                  isOffline: true,
                  title: isMr ? 'सर्व्हर उपलब्ध नाही' : 'Server Unavailable',
                  message: isMr
                      ? 'कृपया इंटरनेट तपासा आणि पुन्हा प्रयत्न करा.'
                      : 'Could not reach support server. Check your connection and retry.',
                  retryLabel: isMr ? 'पुन्हा प्रयत्न करा' : 'Retry',
                  onRetry: _handleRefresh,
                )
              : myComplaints.isEmpty
                  ? AppEmptyState(
                      icon: Icons.inbox_outlined,
                      title: isMr
                          ? 'अद्याप कोणतीही तक्रार नाही'
                          : 'No Complaints Submitted',
                      subtitle: isMr
                          ? 'तुम्ही नोंदवलेल्या सर्व तक्रारी आणि त्यांची स्थिती येथे दिसेल.'
                          : 'Any complaints or issue reports you submit will appear here.',
                      actionLabel: isMr ? 'तक्रार नोंदवा' : 'Submit Complaint',
                      onAction: () => context.push('/support/submit-complaint'),
                    )
                  : RefreshIndicator(
                      onRefresh: _handleRefresh,
                      child: ListView.separated(
                        padding: const EdgeInsets.all(16),
                        itemCount: myComplaints.length,
                        separatorBuilder: (context, index) =>
                            const SizedBox(height: 12),
                        itemBuilder: (context, index) {
                          return _buildComplaintCard(
                            context,
                            myComplaints[index],
                            isMr,
                          );
                        },
                      ),
                    ),
    );
  }

  Widget _buildComplaintCard(
    BuildContext context,
    ComplaintModel c,
    bool isMr,
  ) {
    final Color statusColor;
    final String statusLabel;
    switch (c.status) {
      case ComplaintStatus.open:
        statusColor = AppColors.error;
        statusLabel = isMr ? 'प्रलंबित (Open)' : 'Open';
        break;
      case ComplaintStatus.inReview:
        statusColor = AppColors.warning;
        statusLabel = isMr ? 'तपासणी सुरू' : 'In Review';
        break;
      case ComplaintStatus.resolved:
        statusColor = AppColors.success;
        statusLabel = isMr ? 'निराकरण झाले' : 'Resolved';
        break;
      case ComplaintStatus.closed:
        statusColor = AppColors.textMuted;
        statusLabel = isMr ? 'बंद' : 'Closed';
        break;
    }

    return Container(
      padding: const EdgeInsets.all(15),
      decoration: BoxDecoration(
        color: context.surfaceAdaptive,
        borderRadius: BorderRadius.circular(16),
        border: Border.all(color: context.borderAdaptive),
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Row(
            children: [
              Container(
                padding:
                    const EdgeInsets.symmetric(horizontal: 8, vertical: 3),
                decoration: BoxDecoration(
                  color: context.elevatedAdaptive,
                  borderRadius: BorderRadius.circular(8),
                  border: Border.all(color: context.borderAdaptive),
                ),
                child: Text(
                  c.id,
                  style: TextStyle(
                    fontSize: 11.5,
                    fontWeight: FontWeight.bold,
                    color: context.textSecondaryAdaptive,
                  ),
                ),
              ),
              if (c.rideId != null) ...[
                const SizedBox(width: 8),
                Text(
                  c.rideId!,
                  style: TextStyle(
                    fontSize: 11.5,
                    fontWeight: FontWeight.w700,
                    color: context.isDarkMode
                        ? BrandConfig.accentYellow
                        : BrandConfig.textPrimaryBlack,
                  ),
                ),
              ],
              const Spacer(),
              Container(
                padding:
                    const EdgeInsets.symmetric(horizontal: 9, vertical: 3),
                decoration: BoxDecoration(
                  color: statusColor.withValues(alpha: 0.14),
                  borderRadius: BorderRadius.circular(12),
                ),
                child: Text(
                  statusLabel,
                  style: TextStyle(
                    fontSize: 11,
                    fontWeight: FontWeight.w800,
                    color: statusColor,
                  ),
                ),
              ),
            ],
          ),
          const SizedBox(height: 10),
          Text(
            c.category,
            style: TextStyle(
              fontWeight: FontWeight.w800,
              fontSize: 14,
              color: context.textPrimaryAdaptive,
            ),
          ),
          const SizedBox(height: 4),
          Text(
            c.description,
            style: TextStyle(
              fontSize: 12.5,
              color: context.textSecondaryAdaptive,
            ),
          ),
          if (c.adminNotes != null && c.adminNotes!.trim().isNotEmpty) ...[
            const SizedBox(height: 10),
            Container(
              width: double.infinity,
              padding: const EdgeInsets.all(10),
              decoration: BoxDecoration(
                color: context.elevatedAdaptive,
                borderRadius: BorderRadius.circular(10),
                border: Border.all(color: context.borderAdaptive),
              ),
              child: Text(
                '${isMr ? 'Admin उत्तर: ' : 'Admin Note: '}${c.adminNotes!}',
                style: TextStyle(
                  fontSize: 12,
                  color: context.textPrimaryAdaptive,
                ),
              ),
            ),
          ],
          const SizedBox(height: 8),
          Text(
            c.createdAt,
            style: TextStyle(
              fontSize: 11,
              color: context.textMutedAdaptive,
            ),
          ),
        ],
      ),
    );
  }
}

