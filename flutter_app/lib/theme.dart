import 'package:flutter/material.dart';

/// 九套主题（与旧页面 THEME_DEF / body 类一致）
/// 所有页面都从这里取色，不在页面里写死自己的颜色。
/// 另外带上了旧页面 MEMORY_PALETTE 的 ash / shared 两色（记忆库心形用）。
class AppTheme {
  final String id;
  final String name;
  final Color bg;      // #app 背景 / --desk
  final Color paper;   // --paper
  final Color paper2;  // --paper2（AI 气泡底）
  final Color ink;     // --ink
  final Color soft;    // --soft
  final Color accent;  // --accent（用户气泡/强调）
  final Color line;    // --line
  final Color dot;     // --dot 波点
  final Color danger;  // --danger
  final Color ash;     // 记忆库：关于他的点
  final Color shared;  // 记忆库：你们之间的点
  final Color swatchLight; // 色卡左侧
  final Color swatchDark;  // 色卡右侧
  final bool dual;     // 记忆库双色（黑胶/信纸/票根）
  final bool dark;
  final bool isDefault;    // day
  final bool isNight, isPink, isBlue, isGreen, isVinyl, isPaper, isTicket, isWard, isPearl;

  const AppTheme({
    required this.id,
    required this.name,
    required this.bg,
    required this.paper,
    required this.paper2,
    required this.ink,
    required this.soft,
    required this.accent,
    required this.line,
    required this.dot,
    required this.danger,
    required this.ash,
    required this.shared,
    required this.swatchLight,
    required this.swatchDark,
    required this.dark,
    this.dual = false,
    this.isDefault = false,
    this.isNight = false,
    this.isPink = false,
    this.isBlue = false,
    this.isGreen = false,
    this.isVinyl = false,
    this.isPaper = false,
    this.isTicket = false,
    this.isWard = false,
    this.isPearl = false,
  });

  static const AppTheme kDefault = AppTheme(
    id: 'day', name: '晨光',
    bg: Color(0xFFF4F5F7), paper: Color(0xFFF4F5F7), paper2: Color(0xFFFFFFFF),
    ink: Color(0xFF1C1C1E), soft: Color(0xFF6E7278), accent: Color(0xFF3B3F46),
    line: Color(0xFFE6E8EC), dot: Color(0xFFE6E8EC), danger: Color(0xFFC1554E),
    ash: Color(0xFF5C6470), shared: Color(0xFF8A8F96),
    swatchLight: Color(0xFFF4F5F7), swatchDark: Color(0xFF3B3F46),
    dark: false, isDefault: true,
  );

  static const List<AppTheme> all = [
    AppTheme(
      id: 'day', name: '晨光',
      bg: Color(0xFFF4F5F7), paper: Color(0xFFF4F5F7), paper2: Color(0xFFFFFFFF),
      ink: Color(0xFF1C1C1E), soft: Color(0xFF6E7278), accent: Color(0xFF3B3F46),
      line: Color(0xFFE6E8EC), dot: Color(0xFFE6E8EC), danger: Color(0xFFC1554E),
      ash: Color(0xFF5C6470), shared: Color(0xFF8A8F96),
      swatchLight: Color(0xFFF4F5F7), swatchDark: Color(0xFF3B3F46),
      dark: false, isDefault: true,
    ),
    AppTheme(
      id: 'night', name: '深夜玻璃',
      bg: Color(0xFF16181D), paper: Color(0xFF16181D), paper2: Color(0xFF1F2229),
      ink: Color(0xFFE8EAF0), soft: Color(0xFF8E93A0), accent: Color(0xFF9DB4D0),
      line: Color(0x339DB4D0), dot: Color(0x1A9DB4D0), danger: Color(0xFFC1554E),
      ash: Color(0xFF9DB4D0), shared: Color(0xFFC9D6E8),
      swatchLight: Color(0xFF16181D), swatchDark: Color(0xFF9DB4D0),
      dark: true, isNight: true,
    ),
    AppTheme(
      id: 'pearl', name: '珠光白',
      bg: Color(0xFFE4E5E7), paper: Color(0x59FFFFFF), paper2: Color(0x73FFFFFF),
      ink: Color(0xFF3E3D3B), soft: Color(0xFF94918C), accent: Color(0xFF8C8782),
      line: Color(0xFFDEDCD8), dot: Color(0x00FFFFFF), danger: Color(0xFFB9776E),
      ash: Color(0xFF8C8782), shared: Color(0xFFE9E8E6),
      swatchLight: Color(0xFFE4E5E7), swatchDark: Color(0xFF8C8782),
      dark: false, isPearl: true,
    ),
    AppTheme(
      id: 'pink', name: '软糖',
      bg: Color(0xFFFBEFF0), paper: Color(0xFFFBEFF0), paper2: Color(0xFFFFFDFD),
      ink: Color(0xFF5A3E44), soft: Color(0xFF967A7E), accent: Color(0xFFC98A94),
      line: Color(0xFFF0DADD), dot: Color(0x24C98A94), danger: Color(0xFFC2707A),
      ash: Color(0xFFC98A94), shared: Color(0xFFE3B4BC),
      swatchLight: Color(0xFFFBEFF0), swatchDark: Color(0xFFC98A94),
      dark: false, isPink: true,
    ),
    AppTheme(
      id: 'blue', name: '蓝图',
      bg: Color(0xFFEAF0F6), paper: Color(0xFFEAF0F6), paper2: Color(0xFFFFFFFF),
      ink: Color(0xFF223548), soft: Color(0xFF5D7B96), accent: Color(0xFF4F6F8F),
      line: Color(0x474F6F8F), dot: Color(0x1A4F6F8F), danger: Color(0xFFB0574F),
      ash: Color(0xFF4F6F8F), shared: Color(0xFF8FAEC9),
      swatchLight: Color(0xFFEAF0F6), swatchDark: Color(0xFF4F6F8F),
      dark: false, isBlue: true,
    ),
    AppTheme(
      id: 'green', name: '植物手账',
      bg: Color(0xFFEEF1E6), paper: Color(0xFFEEF1E6), paper2: Color(0xFFFAFBF5),
      ink: Color(0xFF2F3A22), soft: Color(0xFF6D7A5A), accent: Color(0xFF7A8F5C),
      line: Color(0xFFDCE3CE), dot: Color(0x1F7A8F5C), danger: Color(0xFFB05E4E),
      ash: Color(0xFF7A8F5C), shared: Color(0xFFA8BE8A),
      swatchLight: Color(0xFFEEF1E6), swatchDark: Color(0xFF7A8F5C),
      dark: false, isGreen: true,
    ),
    AppTheme(
      id: 'vinyl', name: '午夜黑胶',
      bg: Color(0xFF14161C), paper: Color(0xFF14161C), paper2: Color(0xFF1B1E26),
      ink: Color(0xFFE9E4D8), soft: Color(0xFF9A9686), accent: Color(0xFFC9A96E),
      line: Color(0x2EC9A96E), dot: Color(0x17C9A96E), danger: Color(0xFFC2665C),
      ash: Color(0xFF8FA8C0), shared: Color(0xFFC9A96E),
      swatchLight: Color(0xFF14161C), swatchDark: Color(0xFFC9A96E),
      dark: true, dual: true, isVinyl: true,
    ),
    AppTheme(
      id: 'paper', name: '旧信纸',
      bg: Color(0xFFE4E6E8), paper: Color(0xFFE4E6E8), paper2: Color(0xFFEDEFF1),
      ink: Color(0xFF1F2A3A), soft: Color(0xFF6B7480), accent: Color(0xFFB5483A),
      line: Color(0x291F2A3A), dot: Color(0x1A1F2A3A), danger: Color(0xFFB5483A),
      ash: Color(0xFF1F2A3A), shared: Color(0xFFB5483A),
      swatchLight: Color(0xFFE4E6E8), swatchDark: Color(0xFF1F2A3A),
      dark: false, dual: true, isPaper: true,
    ),
    AppTheme(
      id: 'ticket', name: '票根',
      bg: Color(0xFF4A1820), paper: Color(0xFF4A1820), paper2: Color(0xFFF1E9D6),
      ink: Color(0xFFF1E9D6), soft: Color(0xFFC08C86), accent: Color(0xFFD8B66A),
      line: Color(0x59D8B66A), dot: Color(0x1AD8B66A), danger: Color(0xFFD9838A),
      ash: Color(0xFFF1E9D6), shared: Color(0xFFD8B66A),
      swatchLight: Color(0xFF4A1820), swatchDark: Color(0xFFD8B66A),
      dark: true, dual: true, isTicket: true,
    ),
    AppTheme(
      id: 'ward', name: '病院甜心',
      bg: Color(0xFFE9E1D8), paper: Color(0xFFF4EEE6), paper2: Color(0xFFF1EBE3),
      ink: Color(0xFF2A1A1D), soft: Color(0xFF6A5A5C), accent: Color(0xFF7A1722),
      line: Color(0x597A1722), dot: Color(0x14B3202F), danger: Color(0xFFB3202F),
      ash: Color(0xFF7A1722), shared: Color(0xFFB3202F),
      swatchLight: Color(0xFFE9E1D8), swatchDark: Color(0xFFB3202F),
      dark: false, isWard: true,
    ),
  ];

  static AppTheme of(String? id) {
    for (final t in all) {
      if (t.id == id) return t;
    }
    return all.first;
  }

  /// 用户气泡里字的颜色（深色/浅色主题各自对应）
  Color get userTextColor {
    if (isPearl) return const Color(0xFF3E3D3B);
    if (isVinyl) return const Color(0xFF1A1A1A);
    if (isTicket) return const Color(0xFF3A1218);
    if (isWard) return const Color(0xFF2A1A1D);
    if (isNight) return ink;
    if (isPaper) return ink;
    return Colors.white;
  }

  /// AI 气泡里字的颜色
  Color get aiTextColor {
    if (isPearl) return const Color(0xFF3E3D3B);
    if (isVinyl) return const Color(0xFFE9E4D8);
    if (isTicket) return const Color(0xFF2A1A1A);
    return ink;
  }
}
