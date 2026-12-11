import 'dart:ui' show lerpDouble;
import 'package:flutter/material.dart';
import 'package:flutter_map/flutter_map.dart';
import 'package:latlong2/latlong.dart';
import '../brand/brand_config.dart';
import '../map/map_config.dart';
import '../theme/app_colors.dart';
import '../../data/models/driver_model.dart';

/// Interactive OpenStreetMap widget tailored for DharRide auto-rickshaw bookings.
///
/// Supports embedded card mode or full-bleed backdrop mode with:
/// - Pulsing live user GPS indicator
/// - Distinct pickup & destination markers
/// - Smoothly animated route polyline drawing
/// - Smoothly interpolated assigned driver tracking marker (when real GPS is available)
/// - Smooth camera pan and zoom transitions
class DharashivMapWidget extends StatefulWidget {
  final LatLng pickup;
  final LatLng? destination;
  final LatLng? userLocation;
  final String? pickupLabel;
  final String? destinationLabel;
  final List<DriverModel> nearbyDrivers;
  final DriverModel? assignedDriver;
  final List<LatLng>? routePolyline;
  final double? height;
  final bool isFullScreen;
  final bool showControls;
  final BorderRadius? borderRadius;
  final Function(DriverModel)? onDriverSelected;
  final MapController? externalController;
  final double attributionBottomOffset;
  final VoidCallback? onRecenterPressed;
  final VoidCallback? onTileLoadError;
  final int tileReloadNonce;

  const DharashivMapWidget({
    super.key,
    required this.pickup,
    this.destination,
    this.userLocation,
    this.pickupLabel,
    this.destinationLabel,
    this.nearbyDrivers = const [],
    this.assignedDriver,
    this.routePolyline,
    this.height = 240,
    this.isFullScreen = false,
    this.showControls = true,
    this.borderRadius,
    this.onDriverSelected,
    this.externalController,
    this.attributionBottomOffset = 6,
    this.onRecenterPressed,
    this.onTileLoadError,
    this.tileReloadNonce = 0,
  });

  @override
  State<DharashivMapWidget> createState() => _DharashivMapWidgetState();
}

class _DharashivMapWidgetState extends State<DharashivMapWidget> with TickerProviderStateMixin {
  late final MapController _internalMapController;
  late final AnimationController _pulseController;
  late final AnimationController _routeController;
  late final AnimationController _driverController;
  late final AnimationController _cameraController;

  LatLng? _prevDriverPos;
  LatLng? _targetDriverPos;

  LatLng? _camStartCenter;
  LatLng? _camEndCenter;
  double _camStartZoom = MapConfig.defaultZoom;
  double _camEndZoom = MapConfig.defaultZoom;

  MapController get _controller => widget.externalController ?? _internalMapController;

  bool get _isTestBinding => WidgetsBinding.instance.runtimeType.toString().contains('Test');

  @override
  void initState() {
    super.initState();
    _internalMapController = MapController();

    _pulseController = AnimationController(
      vsync: this,
      duration: const Duration(milliseconds: 1800),
    );
    if (!_isTestBinding && (widget.userLocation != null || widget.assignedDriver != null)) {
      _pulseController.repeat();
    }

    _routeController = AnimationController(
      vsync: this,
      duration: const Duration(milliseconds: 650),
    );
    if (widget.routePolyline != null && widget.routePolyline!.length >= 2) {
      _routeController.value = 1.0;
    }

    _driverController = AnimationController(
      vsync: this,
      duration: const Duration(milliseconds: 700),
    );
    if (widget.assignedDriver?.currentLatitude != null &&
        widget.assignedDriver?.currentLongitude != null) {
      final pos = LatLng(
        widget.assignedDriver!.currentLatitude!,
        widget.assignedDriver!.currentLongitude!,
      );
      _prevDriverPos = pos;
      _targetDriverPos = pos;
      _driverController.value = 1.0;
    }

    _cameraController = AnimationController(
      vsync: this,
      duration: const Duration(milliseconds: 450),
    )..addListener(_onCameraTick);
  }

  @override
  void didUpdateWidget(covariant DharashivMapWidget oldWidget) {
    super.didUpdateWidget(oldWidget);

    // 1. Manage pulsing animation only when needed
    final needsPulse = widget.userLocation != null || widget.assignedDriver != null;
    if (!_isTestBinding) {
      if (needsPulse && !_pulseController.isAnimating) {
        _pulseController.repeat();
      } else if (!needsPulse && _pulseController.isAnimating) {
        _pulseController.stop();
      }
    }

    // 2. Smooth route drawing when polyline changes
    if (widget.routePolyline != oldWidget.routePolyline &&
        widget.routePolyline != null &&
        widget.routePolyline!.length >= 2) {
      _routeController.forward(from: 0.0);
    }

    // 3. Smooth driver marker interpolation when real coordinates update
    final newLat = widget.assignedDriver?.currentLatitude;
    final newLng = widget.assignedDriver?.currentLongitude;
    if (newLat != null && newLng != null) {
      final newPos = LatLng(newLat, newLng);
      if (_targetDriverPos == null) {
        _prevDriverPos = newPos;
        _targetDriverPos = newPos;
        _driverController.value = 1.0;
      } else if (_targetDriverPos != newPos) {
        _prevDriverPos = _interpolatedDriverPos ?? _targetDriverPos;
        _targetDriverPos = newPos;
        _driverController.forward(from: 0.0);
      }
    } else {
      _prevDriverPos = null;
      _targetDriverPos = null;
    }

    // 4. Smooth camera transition when pickup changes significantly
    if (widget.pickup != oldWidget.pickup) {
      _animatedMove(widget.pickup, MapConfig.defaultZoom);
    }
  }

  @override
  void dispose() {
    _pulseController.dispose();
    _routeController.dispose();
    _driverController.dispose();
    _cameraController.removeListener(_onCameraTick);
    _cameraController.dispose();
    super.dispose();
  }

  void _onCameraTick() {
    if (_camStartCenter == null || _camEndCenter == null) return;
    final t = Curves.easeOutCubic.transform(_cameraController.value);
    final lat = lerpDouble(_camStartCenter!.latitude, _camEndCenter!.latitude, t)!;
    final lng = lerpDouble(_camStartCenter!.longitude, _camEndCenter!.longitude, t)!;
    final zoom = lerpDouble(_camStartZoom, _camEndZoom, t)!;
    try {
      _controller.move(LatLng(lat, lng), zoom);
    } catch (_) {
      // Ignore if map controller is not attached yet
    }
  }

  void _animatedMove(LatLng destLocation, double destZoom) {
    if (_isTestBinding) {
      try {
        _controller.move(destLocation, destZoom);
      } catch (_) {}
      return;
    }
    try {
      _camStartCenter = _controller.camera.center;
      _camStartZoom = _controller.camera.zoom;
      _camEndCenter = destLocation;
      _camEndZoom = destZoom;
      _cameraController.forward(from: 0.0);
    } catch (_) {
      // Fallback if camera not ready
    }
  }

  LatLng? get _interpolatedDriverPos {
    if (_targetDriverPos == null) return null;
    if (_prevDriverPos == null) return _targetDriverPos;
    final t = Curves.easeInOut.transform(_driverController.value);
    return LatLng(
      lerpDouble(_prevDriverPos!.latitude, _targetDriverPos!.latitude, t)!,
      lerpDouble(_prevDriverPos!.longitude, _targetDriverPos!.longitude, t)!,
    );
  }

  List<LatLng> _getAnimatedRoutePoints(List<LatLng> fullPoints) {
    if (fullPoints.length < 2) return fullPoints;
    final progress = Curves.easeOutCubic.transform(_routeController.value);
    if (progress >= 0.999) return fullPoints;
    if (progress <= 0.0) return [fullPoints.first];

    final totalSegments = fullPoints.length - 1;
    final exactIndex = progress * totalSegments;
    final wholeIndex = exactIndex.floor().clamp(0, totalSegments - 1);
    final frac = exactIndex - wholeIndex;

    final visible = fullPoints.sublist(0, wholeIndex + 1);
    final p1 = fullPoints[wholeIndex];
    final p2 = fullPoints[wholeIndex + 1];
    visible.add(
      LatLng(
        lerpDouble(p1.latitude, p2.latitude, frac)!,
        lerpDouble(p1.longitude, p2.longitude, frac)!,
      ),
    );
    return visible;
  }

  void _zoomIn() {
    try {
      final zoom = (_controller.camera.zoom + 1).clamp(MapConfig.minZoom, MapConfig.maxZoom);
      _animatedMove(_controller.camera.center, zoom);
    } catch (_) {}
  }

  void _zoomOut() {
    try {
      final zoom = (_controller.camera.zoom - 1).clamp(MapConfig.minZoom, MapConfig.maxZoom);
      _animatedMove(_controller.camera.center, zoom);
    } catch (_) {}
  }

  void _recenter() {
    if (widget.onRecenterPressed != null) {
      widget.onRecenterPressed!();
    } else {
      final target = widget.userLocation ?? widget.pickup;
      _animatedMove(target, MapConfig.defaultZoom);
    }
  }

  @override
  Widget build(BuildContext context) {
    final effectiveRadius = widget.borderRadius ??
        (widget.isFullScreen ? BorderRadius.zero : BorderRadius.circular(16));

    final mapWidget = Stack(
      children: [
        AnimatedBuilder(
          animation: Listenable.merge([
            _pulseController,
            _routeController,
            _driverController,
          ]),
          builder: (context, _) {
            final markers = <Marker>[];

            // 1. Current User Location Marker (Subtle Pulsing GPS Indicator)
            if (widget.userLocation != null) {
              final pulseT = _pulseController.value;
              final pulseSize = 24 + (pulseT * 24);
              final pulseOpacity = (1.0 - pulseT) * 0.42;

              markers.add(
                Marker(
                  point: widget.userLocation!,
                  width: 52,
                  height: 52,
                  child: Stack(
                    alignment: Alignment.center,
                    children: [
                      Container(
                        width: pulseSize,
                        height: pulseSize,
                        decoration: BoxDecoration(
                          shape: BoxShape.circle,
                          color: const Color(0xFF1E88E5).withOpacity(pulseOpacity),
                        ),
                      ),
                      Container(
                        width: 18,
                        height: 18,
                        decoration: BoxDecoration(
                          shape: BoxShape.circle,
                          color: const Color(0xFF1565C0),
                          border: Border.all(color: Colors.white, width: 3),
                          boxShadow: const [
                            BoxShadow(color: Colors.black26, blurRadius: 5, offset: Offset(0, 2)),
                          ],
                        ),
                      ),
                    ],
                  ),
                ),
              );
            }

            // 2. Pickup Marker (Crisp Green Core with Brand Ring)
            markers.add(
              Marker(
                point: widget.pickup,
                width: 42,
                height: 42,
                child: Container(
                  decoration: BoxDecoration(
                    color: BrandConfig.textPrimaryBlack,
                    shape: BoxShape.circle,
                    border: Border.all(color: Colors.white, width: 2.5),
                    boxShadow: const [
                      BoxShadow(color: Colors.black38, blurRadius: 6, offset: Offset(0, 2)),
                    ],
                  ),
                  child: Center(
                    child: Container(
                      width: 16,
                      height: 16,
                      decoration: BoxDecoration(
                        color: AppColors.success,
                        shape: BoxShape.circle,
                        border: Border.all(color: Colors.white, width: 2),
                      ),
                    ),
                  ),
                ),
              ),
            );

            // 3. Destination Marker (Crisp Red Flag Pin)
            if (widget.destination != null) {
              markers.add(
                Marker(
                  point: widget.destination!,
                  width: 42,
                  height: 42,
                  child: Container(
                    decoration: BoxDecoration(
                      color: AppColors.error,
                      shape: BoxShape.circle,
                      border: Border.all(color: Colors.white, width: 2.5),
                      boxShadow: const [
                        BoxShadow(color: Colors.black38, blurRadius: 6, offset: Offset(0, 2)),
                      ],
                    ),
                    child: const Icon(Icons.flag_rounded, color: Colors.white, size: 20),
                  ),
                ),
              );
            }

            // 4. Assigned Driver Tracking Marker (Smoothly Interpolated Real GPS)
            final driverPos = _interpolatedDriverPos;
            if (widget.assignedDriver != null && driverPos != null) {
              final pulseT = _pulseController.value;
              final haloSize = 36 + (pulseT * 18);
              final haloOpacity = (1.0 - pulseT) * 0.45;

              markers.add(
                Marker(
                  point: driverPos,
                  width: 56,
                  height: 56,
                  child: Stack(
                    alignment: Alignment.center,
                    children: [
                      Container(
                        width: haloSize,
                        height: haloSize,
                        decoration: BoxDecoration(
                          shape: BoxShape.circle,
                          color: BrandConfig.accentYellow.withOpacity(haloOpacity),
                        ),
                      ),
                      Container(
                        width: 38,
                        height: 38,
                        decoration: BoxDecoration(
                          color: BrandConfig.textPrimaryBlack,
                          shape: BoxShape.circle,
                          border: Border.all(color: BrandConfig.accentYellow, width: 2.5),
                          boxShadow: const [
                            BoxShadow(color: Colors.black45, blurRadius: 6, offset: Offset(0, 2)),
                          ],
                        ),
                        child: const Icon(
                          Icons.electric_rickshaw,
                          color: BrandConfig.accentYellow,
                          size: 20,
                        ),
                      ),
                    ],
                  ),
                ),
              );
            }

            // 5. Nearby Auto-Rickshaw Markers (Yellow brand styling)
            for (final driver in widget.nearbyDrivers) {
              if (driver.id == widget.assignedDriver?.id) continue;
              if (driver.currentLatitude != null && driver.currentLongitude != null) {
                markers.add(
                  Marker(
                    point: LatLng(driver.currentLatitude!, driver.currentLongitude!),
                    width: 36,
                    height: 36,
                    child: GestureDetector(
                      onTap: () {
                        if (widget.onDriverSelected != null) {
                          widget.onDriverSelected!(driver);
                        }
                      },
                      child: Container(
                        decoration: BoxDecoration(
                          color: BrandConfig.accentYellow,
                          shape: BoxShape.circle,
                          border: Border.all(color: BrandConfig.textPrimaryBlack, width: 2),
                          boxShadow: const [
                            BoxShadow(color: Colors.black38, blurRadius: 5, offset: Offset(0, 2)),
                          ],
                        ),
                        child: const Icon(
                          Icons.electric_rickshaw,
                          color: BrandConfig.textPrimaryBlack,
                          size: 18,
                        ),
                      ),
                    ),
                  ),
                );
              }
            }

            final animatedRoute = (widget.routePolyline != null && widget.routePolyline!.length >= 2)
                ? _getAnimatedRoutePoints(widget.routePolyline!)
                : const <LatLng>[];

            return FlutterMap(
              mapController: _controller,
              options: MapOptions(
                initialCenter: widget.pickup,
                initialZoom: MapConfig.defaultZoom,
                minZoom: MapConfig.minZoom,
                maxZoom: MapConfig.maxZoom,
                interactionOptions: const InteractionOptions(
                  flags: InteractiveFlag.all,
                ),
              ),
              children: [
                // OpenStreetMap Tile Layer with required User-Agent
                TileLayer(
                  key: ValueKey<int>(widget.tileReloadNonce),
                  urlTemplate: MapConfig.tileUrlTemplate,
                  userAgentPackageName: MapConfig.userAgentPackageName,
                  tileBuilder: (context, tileWidget, tile) => tileWidget,
                  errorTileCallback: (tile, error, stackTrace) {
                    if (widget.onTileLoadError != null && mounted) {
                      WidgetsBinding.instance.addPostFrameCallback((_) {
                        if (mounted) {
                          widget.onTileLoadError?.call();
                        }
                      });
                    }
                  },
                ),

                // Smooth Animated Two-Tone Route Polyline Layer
                if (animatedRoute.length >= 2)
                  PolylineLayer(
                    polylines: [
                      Polyline(
                        points: animatedRoute,
                        strokeWidth: 6.0,
                        color: BrandConfig.textPrimaryBlack,
                        borderColor: Colors.white.withOpacity(0.9),
                        borderStrokeWidth: 1.5,
                      ),
                      Polyline(
                        points: animatedRoute,
                        strokeWidth: 2.2,
                        color: BrandConfig.accentYellow,
                      ),
                    ],
                  ),

                // Marker Layer
                MarkerLayer(markers: markers),
              ],
            );
          },
        ),

        // Zoom & Recenter Controls
        if (widget.showControls)
          Positioned(
            right: 14,
            top: widget.isFullScreen ? 90 : 12,
            child: Column(
              children: [
                _buildMapButton(Icons.add, _zoomIn, tooltip: 'Zoom In'),
                const SizedBox(height: 8),
                _buildMapButton(Icons.remove, _zoomOut, tooltip: 'Zoom Out'),
                const SizedBox(height: 8),
                _buildMapButton(Icons.my_location, _recenter, tooltip: 'Recenter'),
              ],
            ),
          ),

        // Mandatory OpenStreetMap Attribution
        Positioned(
          left: 10,
          bottom: widget.attributionBottomOffset,
          child: Container(
            padding: const EdgeInsets.symmetric(horizontal: 6, vertical: 2.5),
            decoration: BoxDecoration(
              color: Colors.white.withOpacity(0.88),
              borderRadius: BorderRadius.circular(4),
              border: Border.all(color: Colors.black12, width: 0.5),
            ),
            child: const Text(
              MapConfig.attribution,
              style: TextStyle(fontSize: 9, color: Colors.black87, fontWeight: FontWeight.w500),
            ),
          ),
        ),
      ],
    );

    if (widget.isFullScreen) {
      return ClipRRect(
        borderRadius: effectiveRadius,
        child: mapWidget,
      );
    }

    return Container(
      height: widget.height,
      decoration: BoxDecoration(
        color: context.surfaceAdaptive,
        borderRadius: effectiveRadius,
        border: Border.all(color: context.borderAdaptive),
        boxShadow: [
          BoxShadow(
            color: Colors.black.withOpacity(0.05),
            blurRadius: 10,
            offset: const Offset(0, 3),
          ),
        ],
      ),
      clipBehavior: Clip.antiAlias,
      child: mapWidget,
    );
  }

  Widget _buildMapButton(IconData icon, VoidCallback onPressed, {required String tooltip}) {
    return Container(
      width: 38,
      height: 38,
      decoration: BoxDecoration(
        color: Colors.white,
        shape: BoxShape.circle,
        border: Border.all(color: AppColors.border),
        boxShadow: const [
          BoxShadow(color: Colors.black12, blurRadius: 6, offset: Offset(0, 2)),
        ],
      ),
      child: IconButton(
        icon: Icon(icon, size: 18, color: BrandConfig.textPrimaryBlack),
        onPressed: onPressed,
        padding: EdgeInsets.zero,
        tooltip: tooltip,
      ),
    );
  }
}
