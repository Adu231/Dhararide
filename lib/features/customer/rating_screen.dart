import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';
import '../../core/brand/brand_config.dart';
import '../../core/theme/app_colors.dart';
import '../../core/widgets/auto_rickshaw_icon.dart';
import '../../core/widgets/custom_buttons.dart';
import '../../core/widgets/responsive_container.dart';
import '../../data/models/ride_rating_model.dart';
import '../../data/repositories/ride_repository.dart';
import '../../data/session/session_manager.dart';

class RatingScreen extends ConsumerStatefulWidget {
  const RatingScreen({super.key});

  @override
  ConsumerState<RatingScreen> createState() => _RatingScreenState();
}

class _RatingScreenState extends ConsumerState<RatingScreen> {
  int _selectedRating = 0;
  final _commentController = TextEditingController();
  final List<({String key, String en, String mr})> _feedbackTags = const [
    (key: 'Polite Driver', en: 'Polite Driver', mr: 'विनम्र चालक'),
    (key: 'Safe Driving', en: 'Safe Driving', mr: 'सुरक्षित वाहन चालवणे'),
    (key: 'Clean Rickshaw', en: 'Clean Rickshaw', mr: 'स्वच्छ रिक्षा'),
    (key: 'Fair Price', en: 'Fair Price', mr: 'योग्य भाडे'),
    (key: 'Quick Pickup', en: 'Quick Pickup', mr: 'त्वरित पिकअप'),
  ];
  final Set<String> _selectedTags = {'Polite Driver', 'Safe Driving'};

  void _submitRating() {
    if (_selectedRating < 1) return;
    final activeRide = ref.read(rideRepositoryProvider).activeRide;
    final user = ref.read(currentUserProvider);
    if (activeRide != null) {
      ref.read(rideRepositoryProvider.notifier).submitRating(
        activeRide.id,
        _selectedRating,
        _commentController.text.trim(),
        customerId: user?.id,
      );
    }
    context.go('/customer/home');
  }

  void _skipRating() {
    final activeRide = ref.read(rideRepositoryProvider).activeRide;
    if (activeRide != null) {
      ref
          .read(rideRepositoryProvider.notifier)
          .markRatingPromptDismissed(activeRide.id);
    }
    context.go('/customer/home');
  }

  @override
  Widget build(BuildContext context) {
    final strings = ref.watch(stringsProvider);

    return ResponsiveContainer(
      appBar: AppBar(title: Text(strings.rateDriver)),
      child: SingleChildScrollView(
        padding: const EdgeInsets.symmetric(horizontal: 24, vertical: 20),
        child: Column(
          children: [
            const AutoRickshawIcon(size: 64),
            const SizedBox(height: 16),
            Text(
              strings.rateYourExperience,
              textAlign: TextAlign.center,
              style: TextStyle(
                fontSize: 18,
                fontWeight: FontWeight.bold,
                color: context.textPrimaryAdaptive,
              ),
            ),
            const SizedBox(height: 20),
            // Stars
            Row(
              mainAxisAlignment: MainAxisAlignment.center,
              children: List.generate(5, (index) {
                final starValue = index + 1;
                final isSelected = starValue <= _selectedRating;
                return IconButton(
                  icon: Icon(
                    isSelected ? Icons.star_rounded : Icons.star_outline_rounded,
                    size: 40,
                    color: isSelected
                        ? BrandConfig.accentYellow
                        : context.textMutedAdaptive,
                  ),
                  onPressed: () => setState(() => _selectedRating = starValue),
                );
              }),
            ),
            const SizedBox(height: 6),
            Text(
              RideRatingModel.labelForStars(_selectedRating, isMr: strings.isMr),
              style: TextStyle(
                fontWeight: FontWeight.bold,
                fontSize: 13.5,
                color: _selectedRating > 0
                    ? (context.isDarkMode
                        ? BrandConfig.accentYellow
                        : BrandConfig.textPrimaryBlack)
                    : context.textSecondaryAdaptive,
              ),
            ),
            const SizedBox(height: 20),
            // Tags
            Wrap(
              spacing: 8,
              runSpacing: 8,
              alignment: WrapAlignment.center,
              children: _feedbackTags.map((tag) {
                final isSelected = _selectedTags.contains(tag.key);
                return FilterChip(
                  label: Text(
                    strings.isMr ? tag.mr : tag.en,
                    style: TextStyle(
                      fontSize: 12,
                      fontWeight: isSelected ? FontWeight.w700 : FontWeight.w500,
                      color: isSelected
                          ? BrandConfig.textPrimaryBlack
                          : context.textPrimaryAdaptive,
                    ),
                  ),
                  selected: isSelected,
                  checkmarkColor: BrandConfig.textPrimaryBlack,
                  selectedColor: BrandConfig.accentYellow,
                  backgroundColor: context.surfaceAdaptive,
                  side: BorderSide(
                    color: isSelected
                        ? BrandConfig.accentYellowDark
                        : context.borderAdaptive,
                  ),
                  onSelected: (val) {
                    setState(() {
                      if (val) {
                        _selectedTags.add(tag.key);
                      } else {
                        _selectedTags.remove(tag.key);
                      }
                    });
                  },
                );
              }).toList(),
            ),
            const SizedBox(height: 24),
            TextField(
              controller: _commentController,
              maxLines: 3,
              style: TextStyle(color: context.textPrimaryAdaptive),
              decoration: InputDecoration(
                hintText: strings.writeFeedback,
              ),
            ),
            const SizedBox(height: 32),
            PrimaryButton(
              text: strings.submit,
              enabled: _selectedRating >= 1,
              onClick: _selectedRating >= 1 ? _submitRating : null,
            ),
            const SizedBox(height: 8),
            TextButton(
              onPressed: _skipRating,
              child: Text(
                strings.isMr ? 'नंतर करू' : 'Maybe Later',
                style: TextStyle(
                  fontWeight: FontWeight.w700,
                  color: context.textSecondaryAdaptive,
                ),
              ),
            ),
          ],
        ),
      ),
    );
  }
}
