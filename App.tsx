import AsyncStorage from '@react-native-async-storage/async-storage';
import { CameraView, useCameraPermissions } from 'expo-camera';
import { StatusBar } from 'expo-status-bar';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  FlatList,
  Image,
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  SafeAreaView,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';

type Shelf = 'to-read' | 'read';
type Book = {
  id: string;
  title: string;
  author: string;
  isbn: string;
  genre: string;
  year: string;
  rating: number;
  shelf: Shelf;
  coverUrl?: string;
};
type Filter = 'all' | Shelf;
type Sort = 'title' | 'author' | 'genre' | 'rating';

const STORAGE_KEY = '@thestacks/books-v1';
const INK = '#26352d';
const GREEN = '#506b52';
const PAPER = '#f5f2eb';
const MUTED = '#81877e';

function coverFor(isbn: string) {
  const clean = isbn.replace(/[^0-9X]/gi, '');
  return clean ? `https://covers.openlibrary.org/b/isbn/${clean}-M.jpg` : undefined;
}

function Cover({ book, large = false }: { book: Book; large?: boolean }) {
  const [failed, setFailed] = useState(false);
  return (
    <View style={[styles.cover, large && styles.coverLarge]}>
      {!!book.coverUrl && !failed ? (
        <Image source={{ uri: book.coverUrl }} style={styles.coverImage} resizeMode="cover" onError={() => setFailed(true)} />
      ) : (
        <View style={styles.coverFallback}>
          <Text style={styles.coverMark}>✳</Text>
          <Text style={styles.coverFallbackTitle} numberOfLines={3}>{book.title || 'Your next chapter'}</Text>
          {!!book.author && <Text style={styles.coverFallbackAuthor} numberOfLines={1}>{book.author}</Text>}
        </View>
      )}
    </View>
  );
}

function Stars({ value, onChange, compact = false }: { value: number; onChange?: (n: number) => void; compact?: boolean }) {
  return (
    <View style={styles.stars}>
      {[1, 2, 3, 4, 5].map((n) => (
        <Text key={n} onPress={() => onChange?.(n)} style={[styles.star, compact && styles.starCompact, n <= value && styles.starFilled]}>{n <= value ? '★' : '☆'}</Text>
      ))}
    </View>
  );
}

export default function App() {
  const [books, setBooks] = useState<Book[]>([]);
  const [ready, setReady] = useState(false);
  const [filter, setFilter] = useState<Filter>('all');
  const [sort, setSort] = useState<Sort>('title');
  const [query, setQuery] = useState('');
  const [formOpen, setFormOpen] = useState(false);
  const [scannerOpen, setScannerOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [title, setTitle] = useState('');
  const [author, setAuthor] = useState('');
  const [isbn, setIsbn] = useState('');
  const [genre, setGenre] = useState('');
  const [year, setYear] = useState('');
  const [shelf, setShelf] = useState<Shelf>('to-read');
  const [rating, setRating] = useState(0);
  const [lookupBusy, setLookupBusy] = useState(false);
  const [scanBusy, setScanBusy] = useState(false);
  const [permission, requestPermission] = useCameraPermissions();
  const scanLock = useRef(false);

  useEffect(() => {
    AsyncStorage.getItem(STORAGE_KEY)
      .then((saved) => { if (saved) setBooks(JSON.parse(saved) as Book[]); })
      .catch(() => Alert.alert('Could not load your shelf', 'Your saved library may be unavailable on this device.'))
      .finally(() => setReady(true));
  }, []);

  useEffect(() => {
    if (ready) AsyncStorage.setItem(STORAGE_KEY, JSON.stringify(books)).catch(() => Alert.alert('Could not save', 'Please check your device storage and try again.'));
  }, [books, ready]);

  const counts = useMemo(() => ({
    all: books.length,
    'to-read': books.filter((b) => b.shelf === 'to-read').length,
    read: books.filter((b) => b.shelf === 'read').length,
  }), [books]);

  const visibleBooks = useMemo(() => {
    const normalized = query.trim().toLocaleLowerCase();
    return books
      .filter((b) => filter === 'all' || b.shelf === filter)
      .filter((b) => !normalized || `${b.title} ${b.author} ${b.genre} ${b.isbn}`.toLocaleLowerCase().includes(normalized))
      .sort((a, b) => {
        if (sort === 'rating') return b.rating - a.rating || a.title.localeCompare(b.title);
        return a[sort].localeCompare(b[sort], undefined, { sensitivity: 'base' });
      });
  }, [books, filter, query, sort]);

  function resetForm() {
    setEditingId(null); setTitle(''); setAuthor(''); setIsbn(''); setGenre(''); setYear(''); setShelf('to-read'); setRating(0);
  }

  function openAdd() { resetForm(); setFormOpen(true); }

  function openEdit(book: Book) {
    setEditingId(book.id); setTitle(book.title); setAuthor(book.author); setIsbn(book.isbn); setGenre(book.genre); setYear(book.year); setShelf(book.shelf); setRating(book.rating); setFormOpen(true);
  }

  function duplicateOf(candidateTitle: string, candidateAuthor: string, candidateIsbn: string, omitId?: string) {
    const cleanIsbn = candidateIsbn.replace(/[^0-9X]/gi, '').toUpperCase();
    const cleanTitle = candidateTitle.trim().toLocaleLowerCase();
    const cleanAuthor = candidateAuthor.trim().toLocaleLowerCase();
    return books.find((b) => {
      if (b.id === omitId) return false;
      const existingIsbn = b.isbn.replace(/[^0-9X]/gi, '').toUpperCase();
      return (cleanIsbn && existingIsbn && cleanIsbn === existingIsbn) ||
        (!!cleanTitle && !!cleanAuthor && b.title.trim().toLocaleLowerCase() === cleanTitle && b.author.trim().toLocaleLowerCase() === cleanAuthor);
    });
  }

  async function lookupBook(value = isbn) {
    const clean = value.replace(/[^0-9X]/gi, '');
    if (!clean) { Alert.alert('Enter an ISBN', 'Type an ISBN to look up its book details.'); return; }
    setLookupBusy(true);
    try {
      const response = await fetch(`https://openlibrary.org/search.json?isbn=${encodeURIComponent(clean)}&fields=title,author_name,first_publish_year,subject,isbn&limit=1`);
      if (!response.ok) throw new Error('Lookup failed');
      const data = await response.json();
      const found = data.docs?.[0];
      if (!found) { setIsbn(clean); Alert.alert('No match found', 'You can still add the book manually.'); return; }
      setTitle(found.title ?? '');
      setAuthor(found.author_name?.[0] ?? '');
      setIsbn(found.isbn?.find((code: string) => code.replace(/[^0-9X]/gi, '') === clean) ?? clean);
      setYear(found.first_publish_year ? String(found.first_publish_year) : '');
      setGenre(found.subject?.[0] ?? '');
      const dupe = duplicateOf(found.title ?? '', found.author_name?.[0] ?? '', clean, editingId ?? undefined);
      if (dupe) Alert.alert('Already on your shelf', `“${dupe.title}” by ${dupe.author} is already in your collection.`);
      else Alert.alert('Book found', 'Details are filled in. Add it to your shelf when ready.');
    } catch {
      Alert.alert('Lookup unavailable', 'Could not reach Open Library. You can enter the details yourself.');
    } finally { setLookupBusy(false); }
  }

  function saveBook() {
    if (!title.trim()) { Alert.alert('Add a title', 'Every book needs a title.'); return; }
    const duplicate = duplicateOf(title, author, isbn, editingId ?? undefined);
    if (duplicate) {
      Alert.alert('Possible duplicate', `“${duplicate.title}” by ${duplicate.author || 'Unknown author'} is already in your library.`);
      return;
    }
    const book: Book = {
      id: editingId ?? `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
      title: title.trim(), author: author.trim(), isbn: isbn.trim(), genre: genre.trim(), year: year.trim(), rating: shelf === 'read' ? rating : 0,
      shelf, coverUrl: coverFor(isbn),
    };
    setBooks((current) => editingId ? current.map((b) => b.id === editingId ? book : b) : [book, ...current]);
    setFormOpen(false); resetForm();
  }

  function removeBook(book: Book) {
    Alert.alert('Remove book?', `Remove “${book.title}” from your library?`, [
      { text: 'Cancel', style: 'cancel' }, { text: 'Remove', style: 'destructive', onPress: () => setBooks((current) => current.filter((b) => b.id !== book.id)) },
    ]);
  }

  function setBookRating(book: Book, nextRating: number) {
    setBooks((current) => current.map((b) => b.id === book.id ? { ...b, rating: nextRating } : b));
  }

  async function startScanner() {
    if (!permission?.granted) {
      const result = await requestPermission();
      if (!result.granted) { Alert.alert('Camera permission needed', 'Allow camera access to scan ISBN barcodes.'); return; }
    }
    scanLock.current = false; setScannerOpen(true);
  }

  async function onBarcodeScanned({ data }: { data: string }) {
    if (scanLock.current) return;
    scanLock.current = true; setScanBusy(true);
    const scanned = data.replace(/[^0-9X]/gi, '');
    setScannerOpen(false); setIsbn(scanned); setFormOpen(true);
    await lookupBook(scanned);
    setScanBusy(false);
  }

  const shelfTabs: { key: Filter; label: string }[] = [
    { key: 'all', label: 'All books' }, { key: 'to-read', label: 'To read' }, { key: 'read', label: 'Read' },
  ];
  const sortOptions: { key: Sort; label: string }[] = [
    { key: 'title', label: 'Title' }, { key: 'author', label: 'Author' }, { key: 'genre', label: 'Genre' }, { key: 'rating', label: 'Rating' },
  ];

  function renderBook({ item }: { item: Book }) {
    return (
      <Pressable style={styles.bookCard} onPress={() => openEdit(item)}>
        <Cover book={item} />
        <View style={styles.bookInfo}>
          <Text style={styles.bookTitle} numberOfLines={2}>{item.title}</Text>
          <Text style={styles.bookAuthor} numberOfLines={1}>{item.author || 'Unknown author'}</Text>
          <View style={styles.bookMeta}>
            {!!item.genre && <Text style={styles.genrePill} numberOfLines={1}>{item.genre}</Text>}
            {!!item.year && <Text style={styles.yearText}>{item.year}</Text>}
          </View>
          {item.shelf === 'read' ? <Stars value={item.rating} compact onChange={(n) => setBookRating(item, n)} /> : <Text style={styles.statusText}>✦  On your reading list</Text>}
          <View style={styles.cardActions}>
            <Pressable onPress={(e) => { e.stopPropagation(); setBooks((current) => current.map((b) => b.id === item.id ? { ...b, shelf: b.shelf === 'read' ? 'to-read' : 'read', rating: b.shelf === 'read' ? 0 : b.rating } : b)); }}>
              <Text style={styles.actionText}>{item.shelf === 'read' ? 'Move to To read' : 'Mark as read'}</Text>
            </Pressable>
            <Pressable onPress={(e) => { e.stopPropagation(); removeBook(item); }}><Text style={styles.deleteText}>Remove</Text></Pressable>
          </View>
        </View>
      </Pressable>
    );
  }

  if (!ready) return <SafeAreaView style={styles.loading}><StatusBar style="dark" /><ActivityIndicator size="large" color={GREEN} /><Text style={styles.loadingText}>Opening your shelves…</Text></SafeAreaView>;

  return (
    <SafeAreaView style={styles.safe}>
      <StatusBar style="dark" />
      <View style={styles.header}>
        <View><Text style={styles.eyebrow}>YOUR PERSONAL LIBRARY</Text><Text style={styles.brand}>the stacks<Text style={styles.brandDot}>.</Text></Text></View>
        <Pressable accessibilityLabel="Scan an ISBN barcode" style={styles.scanButton} onPress={startScanner}><Text style={styles.scanIcon}>▦</Text><Text style={styles.scanLabel}>Scan</Text></Pressable>
      </View>
      <ScrollView showsVerticalScrollIndicator={false} keyboardShouldPersistTaps="handled">
        <View style={styles.intro}><Text style={styles.greeting}>A little room for every story.</Text><Text style={styles.introSub}>Keep track of what you love and what’s next.</Text></View>
        <View style={styles.statsRow}>
          <View style={styles.stat}><Text style={styles.statNumber}>{counts.all}</Text><Text style={styles.statLabel}>IN YOUR LIBRARY</Text></View>
          <View style={styles.statDivider} />
          <View style={styles.stat}><Text style={styles.statNumber}>{counts['to-read']}</Text><Text style={styles.statLabel}>ON YOUR LIST</Text></View>
          <View style={styles.statDivider} />
          <View style={styles.stat}><Text style={styles.statNumber}>{counts.read}</Text><Text style={styles.statLabel}>READ</Text></View>
        </View>
        <View style={styles.shelfHeading}><Text style={styles.sectionTitle}>Your shelves</Text><Pressable onPress={openAdd}><Text style={styles.addButton}>＋ Add a book</Text></Pressable></View>
        <View style={styles.tabs}>{shelfTabs.map((tab) => <Pressable key={tab.key} onPress={() => setFilter(tab.key)} style={[styles.tab, filter === tab.key && styles.tabActive]}><Text style={[styles.tabText, filter === tab.key && styles.tabTextActive]}>{tab.label}<Text style={[styles.tabCount, filter === tab.key && styles.tabCountActive]}>  {counts[tab.key]}</Text></Text></Pressable>)}</View>
        <View style={styles.searchBox}><Text style={styles.searchIcon}>⌕</Text><TextInput value={query} onChangeText={setQuery} placeholder="Search title, author, genre…" placeholderTextColor="#999b93" style={styles.searchInput} returnKeyType="search" /><Pressable onPress={startScanner}><Text style={styles.searchScan}>▦</Text></Pressable></View>
        <View style={styles.sortRow}><Text style={styles.sortCaption}>SORT BY</Text><ScrollView horizontal showsHorizontalScrollIndicator={false}>{sortOptions.map((option) => <Pressable key={option.key} onPress={() => setSort(option.key)} style={[styles.sortChip, sort === option.key && styles.sortChipActive]}><Text style={[styles.sortChipText, sort === option.key && styles.sortChipTextActive]}>{option.label}{sort === option.key ? '  ↕' : ''}</Text></Pressable>)}</ScrollView></View>
        <View style={styles.listHeading}><Text style={styles.listTitle}>{filter === 'all' ? 'Everything on your shelves' : filter === 'read' ? 'Books you’ve read' : 'Waiting to be read'}</Text><Text style={styles.listCount}>{visibleBooks.length} {visibleBooks.length === 1 ? 'book' : 'books'}</Text></View>
        {visibleBooks.length ? <FlatList data={visibleBooks} renderItem={renderBook} keyExtractor={(item) => item.id} scrollEnabled={false} contentContainerStyle={styles.bookList} /> : <View style={styles.emptyState}><Text style={styles.emptyIllustration}>✳</Text><Text style={styles.emptyTitle}>{query ? 'No books found' : 'A fresh, empty shelf'}</Text><Text style={styles.emptyText}>{query ? 'Try another title, author or genre.' : 'Add a book or scan its ISBN to start building your library.'}</Text><Pressable onPress={openAdd} style={styles.emptyButton}><Text style={styles.emptyButtonText}>＋  Add your first book</Text></Pressable></View>}
        <Text style={styles.footer}>Made for your next chapter.</Text>
      </ScrollView>

      <Modal visible={formOpen} animationType="slide" presentationStyle="pageSheet" onRequestClose={() => setFormOpen(false)}>
        <SafeAreaView style={styles.modalSafe}>
          <KeyboardAvoidingView style={styles.modalInner} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
            <View style={styles.modalHeader}><Pressable onPress={() => { setFormOpen(false); resetForm(); }}><Text style={styles.modalCancel}>Cancel</Text></Pressable><Text style={styles.modalTitle}>{editingId ? 'Edit book' : 'Add a book'}</Text><Pressable onPress={saveBook}><Text style={styles.modalSave}>Save</Text></Pressable></View>
            <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={styles.formContent}>
              <Text style={styles.formIntro}>A good book deserves a place on your shelf.</Text>
              <Text style={styles.inputLabel}>ISBN</Text>
              <View style={styles.isbnRow}><TextInput value={isbn} onChangeText={setIsbn} placeholder="Enter ISBN-10 or ISBN-13" keyboardType="default" autoCapitalize="characters" style={[styles.input, styles.isbnInput]} /><Pressable style={styles.lookupButton} onPress={() => lookupBook()} disabled={lookupBusy}>{lookupBusy ? <ActivityIndicator color="#fff" /> : <Text style={styles.lookupText}>Find book</Text>}</Pressable></View>
              <Text style={styles.inputHint}>Search Open Library to fill in details and find a cover.</Text>
              <Text style={styles.inputLabel}>TITLE *</Text><TextInput value={title} onChangeText={setTitle} placeholder="Book title" style={styles.input} />
              <Text style={styles.inputLabel}>AUTHOR</Text><TextInput value={author} onChangeText={setAuthor} placeholder="Author name" style={styles.input} />
              <View style={styles.twoFields}><View style={styles.fieldHalf}><Text style={styles.inputLabel}>GENRE</Text><TextInput value={genre} onChangeText={setGenre} placeholder="e.g. Fiction" style={styles.input} /></View><View style={styles.fieldHalf}><Text style={styles.inputLabel}>YEAR</Text><TextInput value={year} onChangeText={setYear} placeholder="Published" keyboardType="number-pad" style={styles.input} /></View></View>
              <Text style={styles.inputLabel}>SHELF</Text><View style={styles.shelfChoices}>{(['to-read', 'read'] as Shelf[]).map((value) => <Pressable key={value} onPress={() => { setShelf(value); if (value === 'to-read') setRating(0); }} style={[styles.shelfChoice, shelf === value && styles.shelfChoiceActive]}><Text style={[styles.shelfChoiceText, shelf === value && styles.shelfChoiceTextActive]}>{value === 'to-read' ? '◷  To be read' : '✓  Read'}</Text></Pressable>)}</View>
              {shelf === 'read' && <><Text style={styles.inputLabel}>YOUR RATING</Text><Stars value={rating} onChange={setRating} /></>}
              {!!title && <View style={styles.coverPreview}><Cover book={{ id: 'preview', title, author, isbn, genre, year, rating, shelf, coverUrl: coverFor(isbn) }} large /><Text style={styles.previewText}>Cover preview</Text></View>}
            </ScrollView>
          </KeyboardAvoidingView>
        </SafeAreaView>
      </Modal>

      <Modal visible={scannerOpen} animationType="slide" onRequestClose={() => { setScannerOpen(false); scanLock.current = false; }}>
        <SafeAreaView style={styles.scannerSafe}><View style={styles.scannerHeader}><Pressable onPress={() => { setScannerOpen(false); scanLock.current = false; }}><Text style={styles.modalCancel}>Cancel</Text></Pressable><Text style={styles.modalTitle}>Scan a book</Text><View style={{ width: 48 }} /></View><Text style={styles.scannerHint}>Hold the barcode inside the frame</Text><View style={styles.cameraFrame}>{permission?.granted ? <CameraView style={StyleSheet.absoluteFill} facing="back" barcodeScannerSettings={{ barcodeTypes: ['ean13', 'ean8', 'upc_a', 'upc_e'] }} onBarcodeScanned={scanBusy ? undefined : onBarcodeScanned} /> : <Pressable style={styles.permissionBox} onPress={requestPermission}><Text style={styles.permissionText}>Tap to allow camera access</Text></Pressable>}<View pointerEvents="none" style={styles.scanFrame}><View style={styles.scanLine} /></View></View><Text style={styles.scannerFootnote}>ISBN barcode scanning works best in good light.</Text></SafeAreaView>
      </Modal>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: PAPER }, loading: { flex: 1, backgroundColor: PAPER, alignItems: 'center', justifyContent: 'center', gap: 14 }, loadingText: { color: MUTED, fontSize: 14 },
  header: { paddingHorizontal: 24, paddingTop: 12, paddingBottom: 16, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }, eyebrow: { fontSize: 9, letterSpacing: 2, color: GREEN, fontWeight: '700' }, brand: { color: INK, fontSize: 31, fontWeight: '800', letterSpacing: -1.5 }, brandDot: { color: '#bd805e' }, scanButton: { width: 60, height: 56, alignItems: 'center', justifyContent: 'center', borderRadius: 16, backgroundColor: '#e7e9df' }, scanIcon: { fontSize: 22, color: GREEN }, scanLabel: { fontSize: 10, fontWeight: '700', color: GREEN, marginTop: 1 },
  intro: { paddingHorizontal: 24, paddingTop: 14, paddingBottom: 20 }, greeting: { fontSize: 24, color: INK, fontWeight: '700', letterSpacing: -0.5 }, introSub: { fontSize: 13, color: MUTED, marginTop: 6 }, statsRow: { marginHorizontal: 24, flexDirection: 'row', alignItems: 'center', backgroundColor: '#e9e9df', borderRadius: 18, paddingVertical: 16, marginBottom: 30 }, stat: { flex: 1, alignItems: 'center' }, statNumber: { color: INK, fontSize: 22, fontWeight: '700' }, statLabel: { color: MUTED, fontSize: 8, letterSpacing: 1, fontWeight: '700', marginTop: 4 }, statDivider: { height: 28, width: 1, backgroundColor: '#d3d5ca' },
  shelfHeading: { paddingHorizontal: 24, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 14 }, sectionTitle: { fontSize: 20, color: INK, fontWeight: '700' }, addButton: { color: GREEN, fontSize: 13, fontWeight: '700' }, tabs: { flexDirection: 'row', paddingHorizontal: 24, gap: 8, marginBottom: 18 }, tab: { paddingHorizontal: 13, paddingVertical: 9, borderRadius: 20, backgroundColor: '#eae8df' }, tabActive: { backgroundColor: GREEN }, tabText: { fontSize: 12, color: '#687167', fontWeight: '600' }, tabTextActive: { color: '#fff' }, tabCount: { color: '#90958b', fontWeight: '500' }, tabCountActive: { color: '#dce4d9' },
  searchBox: { marginHorizontal: 24, height: 48, borderRadius: 13, paddingHorizontal: 13, backgroundColor: '#fffefa', flexDirection: 'row', alignItems: 'center', borderWidth: 1, borderColor: '#e8e5db' }, searchIcon: { fontSize: 24, color: MUTED, marginRight: 8 }, searchInput: { flex: 1, color: INK, fontSize: 13, paddingVertical: 8 }, searchScan: { color: GREEN, fontSize: 20, paddingLeft: 10 }, sortRow: { marginTop: 15, paddingLeft: 24, flexDirection: 'row', alignItems: 'center', gap: 10 }, sortCaption: { fontSize: 9, color: MUTED, letterSpacing: 1.2, fontWeight: '700' }, sortChip: { paddingHorizontal: 11, paddingVertical: 7, borderRadius: 14, marginRight: 6, backgroundColor: '#eae8df' }, sortChipActive: { backgroundColor: '#dce5d8' }, sortChipText: { fontSize: 11, color: '#737a70' }, sortChipTextActive: { color: GREEN, fontWeight: '700' },
  listHeading: { paddingHorizontal: 24, marginTop: 25, marginBottom: 13, flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }, listTitle: { color: INK, fontSize: 15, fontWeight: '700' }, listCount: { color: MUTED, fontSize: 11 }, bookList: { paddingHorizontal: 24, gap: 12 }, bookCard: { flexDirection: 'row', padding: 11, borderRadius: 17, backgroundColor: '#fffefa', borderWidth: 1, borderColor: '#ece9e0', minHeight: 150 }, cover: { width: 82, height: 120, borderRadius: 8, overflow: 'hidden', backgroundColor: '#e4dfd1' }, coverLarge: { width: 96, height: 138 }, coverImage: { width: '100%', height: '100%' }, coverFallback: { flex: 1, padding: 8, alignItems: 'center', justifyContent: 'center', backgroundColor: '#dbe3d3' }, coverMark: { fontSize: 18, color: GREEN, marginBottom: 3 }, coverFallbackTitle: { color: INK, fontSize: 10, textAlign: 'center', fontWeight: '700' }, coverFallbackAuthor: { color: '#6f786e', fontSize: 8, marginTop: 5, textAlign: 'center' }, bookInfo: { flex: 1, marginLeft: 13, justifyContent: 'center' }, bookTitle: { color: INK, fontSize: 15, lineHeight: 20, fontWeight: '700' }, bookAuthor: { color: MUTED, fontSize: 12, marginTop: 3 }, bookMeta: { flexDirection: 'row', alignItems: 'center', gap: 7, marginTop: 8 }, genrePill: { maxWidth: 130, overflow: 'hidden', color: GREEN, fontSize: 9, fontWeight: '700', backgroundColor: '#edf0e8', paddingHorizontal: 8, paddingVertical: 4, borderRadius: 9 }, yearText: { color: MUTED, fontSize: 10 }, stars: { flexDirection: 'row', alignItems: 'center', gap: 2, marginTop: 6 }, star: { fontSize: 24, color: '#c4c6bc' }, starCompact: { fontSize: 15 }, starFilled: { color: '#bf8b50' }, statusText: { color: GREEN, fontSize: 10, marginTop: 8 }, cardActions: { flexDirection: 'row', justifyContent: 'space-between', marginTop: 9, paddingTop: 7, borderTopWidth: 1, borderTopColor: '#efede6' }, actionText: { color: GREEN, fontSize: 10, fontWeight: '700' }, deleteText: { color: '#a17668', fontSize: 10 },
  emptyState: { marginHorizontal: 24, marginTop: 3, paddingVertical: 36, paddingHorizontal: 24, alignItems: 'center', backgroundColor: '#eeece3', borderRadius: 18 }, emptyIllustration: { fontSize: 36, color: GREEN, marginBottom: 8 }, emptyTitle: { fontSize: 16, color: INK, fontWeight: '700' }, emptyText: { color: MUTED, fontSize: 12, textAlign: 'center', lineHeight: 19, marginTop: 6, maxWidth: 250 }, emptyButton: { marginTop: 17, backgroundColor: GREEN, paddingHorizontal: 18, paddingVertical: 11, borderRadius: 20 }, emptyButtonText: { color: '#fff', fontSize: 12, fontWeight: '700' }, footer: { textAlign: 'center', color: '#a1a399', fontSize: 10, paddingVertical: 30 },
  modalSafe: { flex: 1, backgroundColor: PAPER }, modalInner: { flex: 1 }, modalHeader: { height: 56, paddingHorizontal: 20, flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', borderBottomWidth: 1, borderBottomColor: '#e6e3da' }, modalCancel: { color: GREEN, fontSize: 14, width: 48 }, modalTitle: { color: INK, fontSize: 16, fontWeight: '700' }, modalSave: { color: GREEN, fontSize: 14, fontWeight: '700', width: 48, textAlign: 'right' }, formContent: { padding: 22, paddingBottom: 48 }, formIntro: { fontSize: 20, lineHeight: 27, color: INK, fontWeight: '700', marginBottom: 22 }, inputLabel: { color: '#70776e', letterSpacing: 1.1, fontSize: 9, fontWeight: '700', marginBottom: 7, marginTop: 16 }, input: { height: 48, borderWidth: 1, borderColor: '#e1dfd5', borderRadius: 11, backgroundColor: '#fffefa', paddingHorizontal: 13, color: INK, fontSize: 14 }, isbnRow: { flexDirection: 'row', gap: 8 }, isbnInput: { flex: 1 }, lookupButton: { minWidth: 90, height: 48, alignItems: 'center', justifyContent: 'center', borderRadius: 11, paddingHorizontal: 10, backgroundColor: GREEN }, lookupText: { color: '#fff', fontSize: 12, fontWeight: '700' }, inputHint: { color: MUTED, fontSize: 10, marginTop: 6 }, twoFields: { flexDirection: 'row', gap: 12 }, fieldHalf: { flex: 1 }, shelfChoices: { flexDirection: 'row', gap: 10 }, shelfChoice: { flex: 1, borderWidth: 1, borderColor: '#dfddd3', backgroundColor: '#fffefa', borderRadius: 11, paddingVertical: 13, alignItems: 'center' }, shelfChoiceActive: { backgroundColor: '#e6ebdf', borderColor: '#bcc8b5' }, shelfChoiceText: { color: MUTED, fontSize: 12, fontWeight: '600' }, shelfChoiceTextActive: { color: GREEN, fontWeight: '700' }, coverPreview: { flexDirection: 'row', gap: 14, alignItems: 'center', marginTop: 22 }, previewText: { color: MUTED, fontSize: 12 },
  scannerSafe: { flex: 1, backgroundColor: PAPER }, scannerHeader: { height: 58, paddingHorizontal: 22, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }, scannerHint: { textAlign: 'center', color: INK, fontSize: 17, fontWeight: '700', marginTop: 26, marginBottom: 20 }, cameraFrame: { marginHorizontal: 24, height: 390, overflow: 'hidden', borderRadius: 22, backgroundColor: '#1e2822', alignItems: 'center', justifyContent: 'center' }, scanFrame: { width: '82%', height: 150, borderWidth: 2, borderColor: '#f5f2eb', borderRadius: 12, alignItems: 'center', justifyContent: 'center' }, scanLine: { height: 2, width: '100%', backgroundColor: '#ddaa70' }, scannerFootnote: { textAlign: 'center', color: MUTED, fontSize: 12, marginTop: 18 }, permissionBox: { flex: 1, alignItems: 'center', justifyContent: 'center' }, permissionText: { color: '#fff', fontSize: 14 },
});
