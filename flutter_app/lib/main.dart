import 'package:flutter/material.dart';
import 'chat_page.dart';

void main() {
  WidgetsFlutterBinding.ensureInitialized();
  runApp(const LunelayApp());
}

class LunelayApp extends StatelessWidget {
  const LunelayApp({super.key});

  @override
  Widget build(BuildContext context) {
    return MaterialApp(
      title: 'Lunelay',
      debugShowCheckedModeBanner: false,
      theme: ThemeData(
        useMaterial3: true,
        brightness: Brightness.light,
        scaffoldBackgroundColor: const Color(0xFFF6F4F1),
        colorScheme: ColorScheme.fromSeed(
          seedColor: const Color(0xFF8A7A66),
          surface: const Color(0xFFF6F4F1),
        ),
      ),
      home: const ChatPage(),
    );
  }
}
