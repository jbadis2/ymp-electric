/**
 * YMP Electric — Terms of Use and disclaimer (Greek / English).
 *
 * - First visit, or a new VERSION: a full-screen dialog that must be read to
 *   the end and accepted (two checkboxes) before any tool can be seen or used.
 *   terms-gate.js has already hidden the page with <html class="terms-pending">.
 * - Afterwards: a "Terms of use" link under the tool list opens the same text
 *   read-only, with the date of acceptance.
 * - Acceptance is stored only in this browser (localStorage "ymp:terms").
 * - Language follows <html lang> (set by the shell); the dialog has its own
 *   EL / EN switch, which drives the shell's switch.
 *
 * The Greek text prevails (section 15). Keep both languages section-for-section.
 */
(function () {
  'use strict';

  var VERSION = '1.0';                 // keep equal to TERMS_VERSION in terms-gate.js
  var EFFECTIVE = '2026-12-05';
  var KEY = 'ymp:terms';
  var root = document.documentElement;

  var T = {
    el: {
      title: 'Όροι Χρήσης και Αποποίηση Ευθύνης',
      meta: 'Έκδοση {v} · Ισχύει από {d}',
      summaryTitle: 'Με λίγα λόγια',
      summary: [
        'Τα εργαλεία είναι <b>βοηθήματα υπολογισμού</b>. Δεν είναι μελέτη, ούτε τεχνική συμβουλή, ούτε πιστοποίηση.',
        'Τα αποτελέσματα μπορεί να περιέχουν <b>σφάλματα</b>. Πριν από οποιαδήποτε χρήση τα ελέγχει <b>αρμόδιος μηχανικός</b>.',
        'Την ευθύνη για κάθε μελέτη, απόφαση, εγκατάσταση και υπογραφή την έχει <b>αποκλειστικά ο χρήστης</b>.',
        'Ο διαχειριστής <b>δεν ευθύνεται</b> για ζημίες από τη χρήση, στον μέγιστο βαθμό που επιτρέπει ο νόμος.',
      ],
      sections: [
        ['1. Πεδίο εφαρμογής και αποδοχή',
          '<p>Οι παρόντες Όροι Χρήσης («Όροι») ισχύουν για τη χρήση του ιστότοπου «YMP Electric» και όλων των εργαλείων του: Pitch Calculator, PV Sizing, SLD Editor, Cable Sizing και κάθε εργαλείο που θα προστεθεί αργότερα (στο εξής «τα Εργαλεία»). «Διαχειριστής» είναι ο δημιουργός και διαχειριστής του YMP Electric. «Χρήστης» είναι κάθε πρόσωπο που χρησιμοποιεί τα Εργαλεία.</p>' +
          '<p>Πατώντας «Αποδέχομαι», ο Χρήστης δηλώνει ότι διάβασε ολόκληρους τους Όρους, ότι τους κατανόησε και ότι τους αποδέχεται ρητά, ελεύθερα και ανεπιφύλακτα. Από εκείνη τη στιγμή οι Όροι τον δεσμεύουν. Όποιος δεν συμφωνεί με τους Όρους, ή με μέρος τους, δεν έχει δικαίωμα να χρησιμοποιεί τα Εργαλεία.</p>'],
        ['2. Φύση των Εργαλείων',
          '<p>Τα Εργαλεία είναι <b>βοηθητικά εργαλεία υπολογισμού και σχεδίασης</b>, για διευκόλυνση και για ενδεικτικό ή προκαταρκτικό έλεγχο. Ειδικότερα:</p>' +
          '<ul>' +
          '<li>δεν αποτελούν τεχνική μελέτη, πραγματογνωμοσύνη, τεχνική ή νομική συμβουλή, βεβαίωση ή πιστοποίηση συμμόρφωσης·</li>' +
          '<li>δεν παρέχουν υπηρεσίες μηχανικού και δεν δημιουργούν καμία συμβατική, επαγγελματική ή συμβουλευτική σχέση ανάμεσα στον Διαχειριστή και τον Χρήστη·</li>' +
          '<li>δεν αντικαθιστούν την κρίση, τον έλεγχο και την υπογραφή αρμόδιου, νόμιμα αδειοδοτημένου μηχανικού ή ηλεκτρολόγου εγκαταστάτη·</li>' +
          '<li>δεν είναι εγκεκριμένα, πιστοποιημένα ή ελεγμένα από κανέναν φορέα, όπως ο ΕΛΟΤ, η IEC, η CENELEC, το ΤΕΕ, ο ΔΕΔΔΗΕ ή ο ΑΔΜΗΕ.</li>' +
          '</ul>'],
        ['3. Σε ποιους απευθύνονται',
          '<p>Τα Εργαλεία απευθύνονται σε επαγγελματίες με την κατάλληλη τεχνική εκπαίδευση: μηχανικούς, μελετητές και εγκαταστάτες. Με την αποδοχή, ο Χρήστης δηλώνει ότι:</p>' +
          '<ul>' +
          '<li>είναι ενήλικος·</li>' +
          '<li>χρησιμοποιεί τα Εργαλεία στο πλαίσιο της επαγγελματικής του δραστηριότητας·</li>' +
          '<li>έχει τις γνώσεις που χρειάζονται για να κρίνει αν τα δεδομένα, οι παραδοχές και τα αποτελέσματα είναι σωστά και κατάλληλα.</li>' +
          '</ul>' +
          '<p>Όποιος δεν έχει αυτές τις γνώσεις δεν πρέπει να βασίζεται στα αποτελέσματα.</p>'],
        ['4. Αποκλειστική ευθύνη του Χρήστη',
          '<p>Ο Χρήστης φέρει την αποκλειστική και πλήρη ευθύνη:</p>' +
          '<ul>' +
          '<li>για την ορθότητα και την πληρότητα των δεδομένων που εισάγει, και για την επιλογή μεθόδων, παραδοχών, συντελεστών και ορίων·</li>' +
          '<li>για τον ανεξάρτητο έλεγχο κάθε αποτελέσματος πριν το χρησιμοποιήσει σε μελέτη, προσφορά, παραγγελία, αίτηση σύνδεσης, κατασκευή ή έγγραφο που υπογράφει. Ο έλεγχος γίνεται με χειρόγραφο υπολογισμό, με τα επίσημα κείμενα των προτύπων, με τα φύλλα δεδομένων των κατασκευαστών ή με εγκεκριμένο λογισμικό·</li>' +
          '<li>για τη συμμόρφωση με την ισχύουσα νομοθεσία, τα πρότυπα και τους κανονισμούς, τις απαιτήσεις του διαχειριστή του δικτύου, τις οδηγίες των κατασκευαστών και τους όρους κάθε άδειας ή έγκρισης·</li>' +
          '<li>για κάθε μελέτη, σχέδιο, έκθεση ή άλλο έγγραφο που συντάσσει, υπογράφει ή υποβάλλει. Τα έγγραφα αυτά είναι αποκλειστικά δικό του έργο, ακόμη κι όταν περιέχουν στοιχεία από τα Εργαλεία·</li>' +
          '<li>για την ασφάλεια. Εργασίες σε ηλεκτρικές εγκαταστάσεις γίνονται μόνο από πρόσωπα με την απαιτούμενη άδεια και με τα προβλεπόμενα μέτρα ασφαλείας.</li>' +
          '</ul>'],
        ['5. Περιορισμοί και πιθανά σφάλματα',
          '<p>Ο Χρήστης γνωρίζει και αποδέχεται ότι:</p>' +
          '<ul>' +
          '<li>τα Εργαλεία στηρίζονται σε απλοποιημένα μοντέλα, παραδοχές και στρογγυλοποιήσεις και δεν καλύπτουν κάθε περίπτωση, π.χ. ειδικές συνθήκες εγκατάστασης, μη τυποποιημένα υλικά ή ιδιαίτερες απαιτήσεις έργου·</li>' +
          '<li>οι τιμές από πίνακες προτύπων έχουν μεταφερθεί ή ψηφιοποιηθεί και μπορεί να διαφέρουν από το επίσημο κείμενο. Επίσης, τα πρότυπα και οι κανονισμοί αλλάζουν, και τα Εργαλεία μπορεί να μην είναι ενημερωμένα·</li>' +
          '<li>τα Εργαλεία μπορεί να έχουν σφάλματα λογισμικού, λάθη μεταφοράς ή ελλείψεις, και να συμπεριφέρονται διαφορετικά σε άλλους browsers ή άλλες συσκευές·</li>' +
          '<li>μέρος του κώδικα και του περιεχομένου έχει αναπτυχθεί με τη βοήθεια εργαλείων τεχνητής νοημοσύνης·</li>' +
          '<li>τα αρχεία που εξάγονται (PDF, DXF, SVG, εκτυπώσεις, σύνδεσμοι) μπορεί να εμφανίζονται ή να μετατρέπονται διαφορετικά σε άλλο λογισμικό·</li>' +
          '<li>οι ενδείξεις «επαρκεί», «OK» ή τα χρώματα επιτυχίας είναι αυτόματο αποτέλεσμα υπολογισμού. Δεν βεβαιώνουν ότι κάτι είναι σωστό, ασφαλές ή σύμφωνο με τους κανονισμούς.</li>' +
          '</ul>'],
        ['6. Καμία εγγύηση',
          '<p>Τα Εργαλεία διατίθενται <b>δωρεάν</b>, <b>«ως έχουν»</b> και <b>«όπως είναι διαθέσιμα»</b>, χωρίς καμία ρητή ή σιωπηρή εγγύηση. Ο Διαχειριστής δεν εγγυάται ενδεικτικά:</p>' +
          '<ul>' +
          '<li>την ακρίβεια, την πληρότητα ή την επικαιρότητα των αποτελεσμάτων·</li>' +
          '<li>την καταλληλότητά τους για συγκεκριμένο σκοπό·</li>' +
          '<li>τη συνεχή λειτουργία, χωρίς διακοπές, σφάλματα ή κακόβουλο λογισμικό.</li>' +
          '</ul>' +
          '<p>Ο Διαχειριστής μπορεί να τροποποιήσει, να διακόψει ή να αποσύρει τα Εργαλεία, ολόκληρα ή εν μέρει, οποτεδήποτε και χωρίς ειδοποίηση.</p>'],
        ['7. Περιορισμός και αποκλεισμός ευθύνης',
          '<p>Στον μέγιστο βαθμό που επιτρέπει το εφαρμοστέο δίκαιο, ο Διαχειριστής, και όποιος συνέβαλε στην ανάπτυξη των Εργαλείων, δεν ευθύνεται για καμία ζημία. Αυτό ισχύει για άμεση ή έμμεση ζημία, θετική ζημία ή διαφυγόν κέρδος, παρεπόμενη ή ειδική ζημία και ηθική βλάβη. Η απαλλαγή καλύπτει κάθε ζημία από τη χρήση ή την αδυναμία χρήσης των Εργαλείων, και από την εμπιστοσύνη στα αποτελέσματά τους. Ενδεικτικά καλύπτει ζημίες από:</p>' +
          '<ul>' +
          '<li>λανθασμένη διαστασιολόγηση, υπερθέρμανση, πυρκαγιά ή βλάβη εξοπλισμού·</li>' +
          '<li>απώλεια ενεργειακής παραγωγής·</li>' +
          '<li>απόρριψη μελετών ή αιτήσεων, ή καθυστερήσεις έργων·</li>' +
          '<li>κόστος επανασχεδιασμού ή αντικατάστασης·</li>' +
          '<li>ποινικές ρήτρες ή πρόστιμα·</li>' +
          '<li>αξιώσεις τρίτων·</li>' +
          '<li>απώλεια δεδομένων.</li>' +
          '</ul>' +
          '<p>Αν, παρ’ όλα αυτά, κριθεί ότι ο Διαχειριστής ευθύνεται, η συνολική ευθύνη του περιορίζεται στο ποσό που πλήρωσε ο Χρήστης για τη χρήση. Επειδή τα Εργαλεία διατίθενται δωρεάν, το ποσό αυτό είναι μηδέν (0 €).</p>' +
          '<p>Οι Όροι δεν αποκλείουν ούτε περιορίζουν ευθύνη που, σύμφωνα με αναγκαστικές διατάξεις νόμου, δεν μπορεί να αποκλειστεί ή να περιοριστεί. Τέτοια είναι, για παράδειγμα, η ευθύνη για δόλο ή βαριά αμέλεια. Σε αυτή την περίπτωση η ευθύνη περιορίζεται στο ελάχιστο που επιτρέπει ο νόμος.</p>'],
        ['8. Καμία διαβεβαίωση — Καμία παραπλάνηση',
          '<p>Ο Χρήστης αναγνωρίζει ρητά ότι:</p>' +
          '<ul>' +
          '<li>ο Διαχειριστής δεν του έδωσε καμία δήλωση, υπόσχεση ή διαβεβαίωση ότι τα αποτελέσματα είναι σωστά, πλήρη ή κατάλληλα για τον σκοπό του·</li>' +
          '<li>οι αναφορές σε πρότυπα και μεθόδους, π.χ. «κατά ΕΛΟΤ 60364», δείχνουν μόνο τη βάση που χρησιμοποιεί το Εργαλείο. Δεν βεβαιώνουν ότι το αποτέλεσμα συμμορφώνεται με το πρότυπο·</li>' +
          '<li>γνωρίζει τους περιορισμούς της ενότητας 5 και ότι η απόφαση να χρησιμοποιήσει τα Εργαλεία και τα αποτελέσματά τους είναι δική του, ελεύθερη και ενημερωμένη·</li>' +
          '<li>δεν θα προβάλει απέναντι στον Διαχειριστή ότι παραπλανήθηκε, ότι βασίστηκε δικαιολογημένα στα αποτελέσματα ή ότι θεώρησε τα Εργαλεία επαγγελματική υπηρεσία.</li>' +
          '</ul>'],
        ['9. Αποζημίωση του Διαχειριστή',
          '<p>Ο Χρήστης αναλαμβάνει να απαλλάξει τον Διαχειριστή από κάθε αξίωση τρίτου και να τον αποζημιώσει γι’ αυτήν, μαζί με κάθε σχετική δαπάνη, όπως δικαστικά έξοδα και αμοιβές δικηγόρων. Τρίτοι είναι, για παράδειγμα, πελάτες, εργοδότες, κύριοι έργων, αρχές και ασφαλιστικές εταιρείες. Η υποχρέωση αυτή ισχύει όταν η αξίωση προκύπτει:</p>' +
          '<ul>' +
          '<li>από τη χρήση των Εργαλείων από τον Χρήστη·</li>' +
          '<li>από παραβίαση των Όρων·</li>' +
          '<li>από μελέτες, έγγραφα ή εγκαταστάσεις του Χρήστη.</li>' +
          '</ul>'],
        ['10. Αποτελέσματα που κοινοποιούνται σε τρίτους',
          '<p>Όταν ο Χρήστης μοιράζεται συνδέσμους, εκτυπώσεις ή αρχεία PDF, DXF ή SVG, οφείλει να μην τα παρουσιάζει ως ελεγμένα, πιστοποιημένα ή εγκεκριμένα από τον Διαχειριστή. Οφείλει επίσης να ενημερώνει τους παραλήπτες για τη φύση τους. Το όνομα ή το λογότυπο του YMP Electric σε ένα εξαγόμενο αρχείο δεν σημαίνει έλεγχο ή έγκριση. Ο Διαχειριστής δεν έχει καμία σχέση ή υποχρέωση απέναντι σε τρίτους που λαμβάνουν ή χρησιμοποιούν τέτοια αποτελέσματα.</p>'],
        ['11. Πρότυπα, εμπορικά σήματα και τρίτοι',
          '<p>Οι αναφορές σε πρότυπα (ΕΛΟΤ, HD, EN, IEC), φορείς, κατασκευαστές, προϊόντα ή λογισμικό, π.χ. AutoCAD, γίνονται μόνο για αναγνώριση. Δεν σημαίνουν συνεργασία, υποστήριξη ή έγκριση. Τα πνευματικά δικαιώματα των προτύπων ανήκουν στους φορείς που τα εκδίδουν, και τα εμπορικά σήματα στους δικαιούχους τους. Τα Εργαλεία δεν αντικαθιστούν την αγορά και τη μελέτη των επίσημων κειμένων.</p>'],
        ['12. Πνευματική ιδιοκτησία',
          '<p>Ο κώδικας, ο σχεδιασμός, το λογότυπο και τα κείμενα του YMP Electric ανήκουν στον Διαχειριστή. Ο Χρήστης μπορεί να χρησιμοποιεί τα Εργαλεία και τα αποτελέσματα που παράγει στις δικές του εργασίες, σύμφωνα με τους Όρους. Χωρίς γραπτή άδεια του Διαχειριστή απαγορεύεται:</p>' +
          '<ul>' +
          '<li>να αντιγράψει, να αναδιανείμει ή να πωλήσει τον κώδικα ή τον ιστότοπο·</li>' +
          '<li>να τα παρουσιάσει ως δικό του έργο.</li>' +
          '</ul>' +
          '<p>Απαγορεύονται επίσης η αυτοματοποιημένη μαζική πρόσβαση και κάθε παράνομη χρήση.</p>'],
        ['13. Δεδομένα και ιδιωτικότητα',
          '<p>Τα Εργαλεία λειτουργούν εξ ολοκλήρου στον browser του Χρήστη. Ο Διαχειριστής δεν συλλέγει, δεν αποθηκεύει και δεν επεξεργάζεται τα δεδομένα που εισάγει ο Χρήστης. Δεν υπάρχουν λογαριασμοί χρηστών, cookies παρακολούθησης ή εργαλεία στατιστικών.</p>' +
          '<p>Οι ρυθμίσεις (γλώσσα, θέμα), οι τιμές και τα σχέδια που επεξεργάζεται ο Χρήστης, καθώς και η αποδοχή των Όρων, αποθηκεύονται μόνο στη συσκευή του (τοπική αποθήκευση του browser). Ο Χρήστης μπορεί να τα διαγράψει οποτεδήποτε. Την ευθύνη για αντίγραφα ασφαλείας την έχει ο Χρήστης. Ο Διαχειριστής δεν ευθύνεται για απώλεια δεδομένων.</p>' +
          '<p>Ο ιστότοπος φιλοξενείται στο GitHub Pages (GitHub, Inc.) και οι γραμματοσειρές φορτώνονται από το Google Fonts (Google). Οι πάροχοι αυτοί λαμβάνουν τεχνικά στοιχεία, όπως τη διεύθυνση IP, σύμφωνα με τις δικές τους πολιτικές. Ο «Σύνδεσμος» που αντιγράφει ο Χρήστης περιέχει τα δεδομένα του, και όποιος τον λάβει μπορεί να τα δει.</p>'],
        ['14. Αλλαγές των Όρων',
          '<p>Ο Διαχειριστής μπορεί να τροποποιεί τους Όρους. Κάθε νέα έκδοση εμφανίζεται πριν από την επόμενη χρήση και χρειάζεται νέα αποδοχή. Οι Όροι ισχύουν όπως ήταν τη στιγμή κάθε χρήσης.</p>'],
        ['15. Λοιπές διατάξεις',
          '<p>Αν κάποιος όρος κριθεί άκυρος ή ανεφάρμοστος, οι υπόλοιποι εξακολουθούν να ισχύουν. Ο άκυρος όρος αντικαθίσταται από έγκυρο όρο, όσο το δυνατόν πλησιέστερο στον σκοπό του. Αν ο Διαχειριστής δεν ασκήσει κάποιο δικαίωμά του, δεν σημαίνει ότι παραιτείται από αυτό. Οι Όροι αποτελούν την πλήρη συμφωνία για τη χρήση των Εργαλείων. Αν το ελληνικό και το αγγλικό κείμενο διαφέρουν, υπερισχύει το ελληνικό.</p>'],
        ['16. Εφαρμοστέο δίκαιο και δικαιοδοσία',
          '<p>Οι Όροι διέπονται από το ελληνικό δίκαιο. Για κάθε διαφορά αρμόδια είναι αποκλειστικά τα δικαστήρια της Αθήνας. Ισχύουν πάντα οι αναγκαστικές διατάξεις που προστατεύουν τους καταναλωτές.</p>'],
        ['17. Επικοινωνία',
          '<p>Για ερωτήσεις ή για να αναφέρετε σφάλμα: <a href="https://github.com/jbadis2/ymp-electric/issues" target="_blank" rel="noopener noreferrer">github.com/jbadis2/ymp-electric</a>.</p>'],
      ],
      check1: 'Διάβασα ολόκληρους τους Όρους Χρήσης και τους αποδέχομαι.',
      check2: 'Κατανοώ ότι τα αποτελέσματα είναι ενδεικτικά, ότι πρέπει να ελέγχονται από αρμόδιο μηχανικό και ότι τα χρησιμοποιώ με αποκλειστικά δική μου ευθύνη.',
      scrollHint: 'Διαβάστε τους όρους μέχρι το τέλος.',
      accept: 'Αποδέχομαι και συνεχίζω',
      decline: 'Δεν αποδέχομαι',
      declined: 'Χωρίς αποδοχή των Όρων δεν μπορείτε να χρησιμοποιήσετε τα εργαλεία.',
      close: 'Κλείσιμο',
      acceptedOn: 'Αποδεχτήκατε την έκδοση {v} στις {d}.',
      link: 'Όροι χρήσης',
      langAria: 'Γλώσσα',
    },
    en: {
      title: 'Terms of Use and Disclaimer',
      meta: 'Version {v} · Effective {d}',
      summaryTitle: 'In short',
      summary: [
        'The tools are <b>calculation aids</b>. They are not a design study, technical advice or certification.',
        'Results may contain <b>errors</b>. A <b>competent engineer</b> must check them before any use.',
        'The user is <b>solely responsible</b> for every study, decision, installation and signature.',
        'The operator <b>accepts no liability</b> for damage from use, to the fullest extent permitted by law.',
      ],
      sections: [
        ['1. Scope and acceptance',
          '<p>These Terms of Use (the “Terms”) apply to the use of the “YMP Electric” website and all its tools: Pitch Calculator, PV Sizing, SLD Editor, Cable Sizing and any tool added later (the “Tools”). The “Operator” is the creator and operator of YMP Electric. The “User” is anyone who uses the Tools.</p>' +
          '<p>By clicking “I accept”, the User confirms that they have read all of the Terms, that they understand them, and that they accept them expressly, freely and without reservation. From that moment the Terms are binding on them. Anyone who does not agree with the Terms, or with any part of them, may not use the Tools.</p>'],
        ['2. Nature of the Tools',
          '<p>The Tools are <b>calculation and drawing aids</b>, for convenience and for indicative or preliminary checks. In particular, the Tools:</p>' +
          '<ul>' +
          '<li>are not an engineering design, expert opinion, technical or legal advice, or certificate or certification of compliance;</li>' +
          '<li>do not provide engineering services and create no contractual, professional or advisory relationship between the Operator and the User;</li>' +
          '<li>do not replace the judgement, checks and signature of a competent, duly licensed engineer or electrical installer;</li>' +
          '<li>are not approved, certified or checked by any body, such as ELOT, IEC, CENELEC, the Technical Chamber of Greece (TEE), HEDNO or IPTO.</li>' +
          '</ul>'],
        ['3. Intended users',
          '<p>The Tools are for professionals with suitable technical training: engineers, designers and installers. By accepting, the User confirms that they:</p>' +
          '<ul>' +
          '<li>are an adult;</li>' +
          '<li>use the Tools in the course of their professional activity;</li>' +
          '<li>have the knowledge needed to judge whether the inputs, assumptions and results are correct and suitable.</li>' +
          '</ul>' +
          '<p>Anyone without that knowledge must not rely on the results.</p>'],
        ['4. Sole responsibility of the User',
          '<p>The User bears sole and full responsibility:</p>' +
          '<ul>' +
          '<li>for the accuracy and completeness of the data they enter, and for the choice of methods, assumptions, factors and limits;</li>' +
          '<li>for checking every result independently before using it in a design, quotation, order, grid-connection application, construction or signed document. The check is made by hand calculation, with the official texts of the standards, with the manufacturers’ datasheets or with approved software;</li>' +
          '<li>for compliance with applicable law, standards and regulations, the grid operator’s requirements, the manufacturers’ instructions and the terms of every licence or approval;</li>' +
          '<li>for every design, drawing, report or other document they prepare, sign or submit. These documents are solely their own work, even when they contain information from the Tools;</li>' +
          '<li>for safety. Work on electrical installations may only be done by persons holding the required licence, with the required safety measures.</li>' +
          '</ul>'],
        ['5. Limitations and possible errors',
          '<p>The User knows and accepts that:</p>' +
          '<ul>' +
          '<li>the Tools rely on simplified models, assumptions and rounding and do not cover every case, e.g. special installation conditions, non-standard materials or particular project requirements;</li>' +
          '<li>values from tables in standards have been transcribed or digitised and may differ from the official text. Standards and regulations also change, and the Tools may not be up to date;</li>' +
          '<li>the Tools may contain software bugs, transcription errors or omissions, and may behave differently in other browsers or on other devices;</li>' +
          '<li>part of the code and content was developed with the help of artificial-intelligence tools;</li>' +
          '<li>exported files (PDF, DXF, SVG, printouts, links) may display or convert differently in other software;</li>' +
          '<li>indications such as “adequate”, “OK” or success colours are automatic results of a calculation. They do not confirm that anything is correct, safe or compliant with regulations.</li>' +
          '</ul>'],
        ['6. No warranty',
          '<p>The Tools are provided <b>free of charge</b>, <b>“as is”</b> and <b>“as available”</b>, without any express or implied warranty. Among other things, the Operator does not warrant:</p>' +
          '<ul>' +
          '<li>that the results are accurate, complete or up to date;</li>' +
          '<li>that they are fit for a particular purpose;</li>' +
          '<li>that the Tools will run without interruption, errors or malicious software.</li>' +
          '</ul>' +
          '<p>The Operator may change, suspend or withdraw the Tools, in whole or in part, at any time and without notice.</p>'],
        ['7. Limitation and exclusion of liability',
          '<p>To the fullest extent permitted by applicable law, the Operator, and anyone who contributed to the development of the Tools, is not liable for any damage. This applies to direct or indirect damage, actual loss or loss of profit, consequential or special damage, and non-material harm. The exclusion covers any damage from the use of the Tools or the inability to use them, and from reliance on their results. Among other things, it covers damage from:</p>' +
          '<ul>' +
          '<li>incorrect sizing, overheating, fire or equipment damage;</li>' +
          '<li>loss of energy production;</li>' +
          '<li>rejected designs or applications, or project delays;</li>' +
          '<li>the cost of redesign or replacement;</li>' +
          '<li>contractual penalties or fines;</li>' +
          '<li>third-party claims;</li>' +
          '<li>loss of data.</li>' +
          '</ul>' +
          '<p>If the Operator is nevertheless found liable, their total liability is limited to the amount the User paid for the use. Since the Tools are free of charge, that amount is zero (€0).</p>' +
          '<p>The Terms do not exclude or limit liability that mandatory law does not allow to be excluded or limited. One example is liability for wilful misconduct or gross negligence. In that case, liability is limited to the minimum the law permits.</p>'],
        ['8. No representations — no misleading',
          '<p>The User expressly acknowledges that:</p>' +
          '<ul>' +
          '<li>the Operator has made no statement, promise or assurance that the results are correct, complete or suitable for the User’s purpose;</li>' +
          '<li>references to standards and methods, e.g. “to ELOT 60364”, only show the basis the Tool uses. They do not confirm that the result complies with the standard;</li>' +
          '<li>they are aware of the limitations in section 5, and their decision to use the Tools and their results is their own, free and informed;</li>' +
          '<li>they will not claim against the Operator that they were misled, that they reasonably relied on the results, or that they took the Tools to be a professional service.</li>' +
          '</ul>'],
        ['9. Indemnity',
          '<p>The User agrees to indemnify and hold the Operator harmless against any third-party claim, together with all related costs, such as court costs and legal fees. Third parties include, for example, clients, employers, project owners, authorities and insurers. This obligation applies when the claim arises from:</p>' +
          '<ul>' +
          '<li>the User’s use of the Tools;</li>' +
          '<li>a breach of the Terms;</li>' +
          '<li>the User’s designs, documents or installations.</li>' +
          '</ul>'],
        ['10. Results shared with third parties',
          '<p>When the User shares links, printouts or PDF, DXF or SVG files, they must not present them as checked, certified or approved by the Operator. They must also inform the recipients of their nature. The YMP Electric name or logo on an exported file does not mean it was checked or approved. The Operator has no relationship with, or obligation to, third parties who receive or use such results.</p>'],
        ['11. Standards, trademarks and third parties',
          '<p>References to standards (ELOT, HD, EN, IEC), bodies, manufacturers, products or software, e.g. AutoCAD, are for identification only. They do not mean cooperation, endorsement or approval. Copyright in the standards belongs to the bodies that publish them, and trademarks belong to their owners. The Tools do not replace buying and studying the official texts.</p>'],
        ['12. Intellectual property',
          '<p>The code, design, logo and texts of YMP Electric belong to the Operator. The User may use the Tools, and the results they produce, in their own work under these Terms. Without the Operator’s written permission, the User may not:</p>' +
          '<ul>' +
          '<li>copy, redistribute or sell the code or the website;</li>' +
          '<li>present them as their own work.</li>' +
          '</ul>' +
          '<p>Automated bulk access and any unlawful use are also prohibited.</p>'],
        ['13. Data and privacy',
          '<p>The Tools run entirely in the User’s browser. The Operator does not collect, store or process the data the User enters. There are no user accounts, no tracking cookies and no analytics.</p>' +
          '<p>Settings (language, theme), the values and drawings the User works on, and the acceptance of the Terms are stored only on the User’s device (the browser’s local storage). The User can delete them at any time. Backups are the User’s responsibility. The Operator is not liable for loss of data.</p>' +
          '<p>The website is hosted on GitHub Pages (GitHub, Inc.) and its fonts are loaded from Google Fonts (Google). These providers receive technical data, such as the IP address, under their own policies. A “Link” the User copies contains their inputs, and anyone who receives it can see them.</p>'],
        ['14. Changes to the Terms',
          '<p>The Operator may change the Terms. Each new version is shown before the next use and must be accepted again. The Terms apply as they stood at the time of each use.</p>'],
        ['15. Miscellaneous',
          '<p>If any provision is found invalid or unenforceable, the rest remain in force. The invalid provision is replaced by a valid one that comes as close as possible to its purpose. If the Operator does not exercise a right, this does not mean they waive it. The Terms are the entire agreement on the use of the Tools. If the Greek and English texts differ, the Greek text prevails.</p>'],
        ['16. Governing law and jurisdiction',
          '<p>The Terms are governed by Greek law. The courts of Athens have exclusive jurisdiction over any dispute. Mandatory provisions that protect consumers always apply.</p>'],
        ['17. Contact',
          '<p>For questions or to report an error: <a href="https://github.com/jbadis2/ymp-electric/issues" target="_blank" rel="noopener noreferrer">github.com/jbadis2/ymp-electric</a>.</p>'],
      ],
      check1: 'I have read all of the Terms of Use and I accept them.',
      check2: 'I understand that the results are indicative, that a competent engineer must check them, and that I use them entirely at my own responsibility.',
      scrollHint: 'Read the terms to the end.',
      accept: 'I accept and continue',
      decline: 'I do not accept',
      declined: 'You cannot use the tools without accepting the Terms.',
      close: 'Close',
      acceptedOn: 'You accepted version {v} on {d}.',
      link: 'Terms of use',
      langAria: 'Language',
    },
  };

  /* ── helpers ─────────────────────────────────────────────────────────── */
  function lang() { return root.lang === 'en' ? 'en' : 'el'; }
  function fmtDate(iso) {
    var d = new Date(iso);
    if (isNaN(d)) return iso;
    return d.toLocaleDateString(lang() === 'en' ? 'en-GB' : 'el-GR', { day: 'numeric', month: 'long', year: 'numeric' });
  }
  function fill(s, p) { return s.replace(/\{(\w+)\}/g, function (_, k) { return p[k] != null ? p[k] : ''; }); }
  function readRecord() {
    try {
      var r = JSON.parse(localStorage.getItem(KEY) || 'null');
      return r && r.version === VERSION ? r : null;
    } catch (e) { return null; }
  }
  var sessionAccepted = null;   // fallback when localStorage is blocked
  function record() { return readRecord() || sessionAccepted; }
  function el(tag, cls, html) {
    var n = document.createElement(tag);
    if (cls) n.className = cls;
    if (html != null) n.innerHTML = html;
    return n;
  }

  /* ── dialog ──────────────────────────────────────────────────────────── */
  var gate, body, end, c1, c2, acceptBtn, hint, declinedMsg, acceptedMsg, closeBtn, actions;
  var readToEnd = false;
  var mode = 'gate';            // 'gate' (must accept) | 'view' (read again)
  var lastFocus = null;

  function build() {
    gate = el('div', 'terms-gate');
    gate.id = 'terms-gate';
    gate.setAttribute('role', 'dialog');
    gate.setAttribute('aria-modal', 'true');
    gate.setAttribute('aria-labelledby', 'terms-title');
    gate.hidden = true;
    gate.innerHTML =
      '<div class="terms-card">' +
        '<header class="terms-head">' +
          '<div><h1 id="terms-title" tabindex="-1"></h1><p class="terms-meta"></p></div>' +
          '<div class="terms-lang" role="group"><button type="button" data-terms-lang="el" lang="el">EL</button><button type="button" data-terms-lang="en" lang="en">EN</button></div>' +
        '</header>' +
        '<div class="terms-body" tabindex="0"></div>' +
        '<footer class="terms-foot">' +
          '<div class="terms-checks">' +
            '<label class="terms-check"><input type="checkbox" id="terms-c1" disabled><span></span></label>' +
            '<label class="terms-check"><input type="checkbox" id="terms-c2" disabled><span></span></label>' +
          '</div>' +
          '<p class="terms-accepted"></p>' +
          '<p class="terms-declined" role="alert" hidden></p>' +
          '<div class="terms-actions">' +
            '<span class="terms-hint" aria-live="polite"></span>' +
            '<button type="button" class="btn terms-decline"></button>' +
            '<button type="button" class="btn terms-accept" disabled></button>' +
            '<button type="button" class="btn terms-close"></button>' +
          '</div>' +
        '</footer>' +
      '</div>';
    document.body.appendChild(gate);

    body = gate.querySelector('.terms-body');
    c1 = gate.querySelector('#terms-c1');
    c2 = gate.querySelector('#terms-c2');
    acceptBtn = gate.querySelector('.terms-accept');
    closeBtn = gate.querySelector('.terms-close');
    hint = gate.querySelector('.terms-hint');
    declinedMsg = gate.querySelector('.terms-declined');
    acceptedMsg = gate.querySelector('.terms-accepted');
    actions = gate.querySelector('.terms-actions');

    c1.addEventListener('change', sync);
    c2.addEventListener('change', sync);
    acceptBtn.addEventListener('click', accept);
    gate.querySelector('.terms-decline').addEventListener('click', function () {
      declinedMsg.hidden = false;
    });
    closeBtn.addEventListener('click', close);
    gate.addEventListener('keydown', onKey);
    body.addEventListener('scroll', checkEnd, { passive: true });
    window.addEventListener('resize', checkEnd);
    for (var b of gate.querySelectorAll('[data-terms-lang]')) {
      b.addEventListener('click', function (e) { switchLang(e.currentTarget.dataset.termsLang); });
    }
  }

  function render() {
    var s = T[lang()];
    gate.setAttribute('lang', lang());
    gate.querySelector('#terms-title').textContent = s.title;
    gate.querySelector('.terms-meta').textContent = fill(s.meta, { v: VERSION, d: fmtDate(EFFECTIVE) });
    gate.querySelector('.terms-lang').setAttribute('aria-label', s.langAria);
    for (var b of gate.querySelectorAll('[data-terms-lang]')) {
      b.setAttribute('aria-pressed', String(b.dataset.termsLang === lang()));
    }
    var html = '<section class="terms-summary"><h2>' + s.summaryTitle + '</h2><ul>' +
      s.summary.map(function (x) { return '<li>' + x + '</li>'; }).join('') + '</ul></section>';
    html += s.sections.map(function (sec) { return '<section><h2>' + sec[0] + '</h2>' + sec[1] + '</section>'; }).join('');
    html += '<span class="terms-end" aria-hidden="true"></span>';
    var top = body.scrollTop;
    body.innerHTML = html;
    body.scrollTop = top;
    end = body.querySelector('.terms-end');
    gate.querySelector('.terms-check:nth-child(1) span').textContent = s.check1;
    gate.querySelector('.terms-check:nth-child(2) span').textContent = s.check2;
    gate.querySelector('.terms-decline').textContent = s.decline;
    acceptBtn.textContent = s.accept;
    closeBtn.textContent = s.close;
    declinedMsg.textContent = s.declined;
    var rec = record();
    acceptedMsg.textContent = rec ? fill(s.acceptedOn, { v: VERSION, d: fmtDate(rec.acceptedAt) }) : '';
    var link = document.getElementById('terms-link');
    if (link) link.textContent = s.link;
    sync();
  }

  function checkEnd() {
    if (readToEnd || !end || gate.hidden) return;
    var b = body.getBoundingClientRect();
    if (end.getBoundingClientRect().top <= b.bottom + 4) {
      readToEnd = true;
      sync();
    }
  }

  function sync() {
    if (!gate) return;
    c1.disabled = c2.disabled = !readToEnd;
    acceptBtn.disabled = !(readToEnd && c1.checked && c2.checked);
    hint.textContent = readToEnd ? '' : T[lang()].scrollHint;
  }

  function switchLang(l) {
    if (l === lang()) return;
    // Drive the shell's own switch, so the whole app (and its saved choice) follows.
    var shellBtn = document.querySelector('.topbar [data-lang="' + l + '"]');
    if (shellBtn) shellBtn.click();
    if (lang() !== l) { root.lang = l; }
    render();
  }

  function accept() {
    if (acceptBtn.disabled) return;
    var rec = { version: VERSION, acceptedAt: new Date().toISOString() };
    try { localStorage.setItem(KEY, JSON.stringify(rec)); } catch (e) { /* blocked */ }
    sessionAccepted = rec;
    root.classList.remove('terms-pending');
    hide();
    var main = document.getElementById('main');
    if (main) main.focus({ preventScroll: true });
  }

  function open(m) {
    mode = m;
    gate.dataset.mode = m;
    if (m === 'view') {
      readToEnd = true;
      lastFocus = document.activeElement;
      setOthersInert(true);
    }
    declinedMsg.hidden = true;
    render();
    gate.hidden = false;
    body.scrollTop = 0;
    requestAnimationFrame(checkEnd);
    gate.querySelector('#terms-title').focus({ preventScroll: true });
  }

  function hide() {
    gate.hidden = true;
    setOthersInert(false);
  }

  function close() {
    if (mode !== 'view') return;
    hide();
    if (lastFocus && lastFocus.focus) lastFocus.focus();
  }

  function setOthersInert(on) {
    for (var n of document.body.children) {
      if (n === gate) continue;
      if (on) n.setAttribute('inert', '');
      else n.removeAttribute('inert');
    }
  }

  function onKey(e) {
    if (e.key === 'Escape' && mode === 'view') { e.preventDefault(); close(); return; }
    if (e.key !== 'Tab') return;
    var f = [].filter.call(gate.querySelectorAll('button, input, a[href], [tabindex="0"]'), function (n) {
      return !n.disabled && n.offsetParent !== null;
    });
    if (!f.length) return;
    var first = f[0], last = f[f.length - 1];
    if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
    else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
  }

  /* "Terms of use" link under the tool list on the home page. */
  function addLink() {
    var home = document.getElementById('tool-home');
    if (!home || document.getElementById('terms-link')) return;
    var a = el('button', 'terms-link');
    a.type = 'button';
    a.id = 'terms-link';
    a.addEventListener('click', function () { open('view'); });
    var p = el('p', 'terms-link-row');
    p.appendChild(a);
    home.appendChild(p);
  }

  /* ── start ───────────────────────────────────────────────────────────── */
  function init() {
    build();
    addLink();
    render();
    new MutationObserver(render).observe(root, { attributes: true, attributeFilter: ['lang'] });
    if (!record()) {
      root.classList.add('terms-pending');
      open('gate');
    }
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})();
