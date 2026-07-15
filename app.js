// STERIS Surgical Stock Controller Logic
let inventoryData = [];
let lastChatQueryResult = null;
let recognition = null;
let isListening = false;

// DOM Elements
const inventoryTableBody = document.getElementById('inventory-table-body');
const searchInput = document.getElementById('search-input');
const categoryFilter = document.getElementById('category-filter');
const chatBox = document.getElementById('chat-box');
const chatInput = document.getElementById('chat-input');

// Stat Counters
const valTotalStock = document.getElementById('val-total-stock');
const valLowStock = document.getElementById('val-low-stock');
const valOutStock = document.getElementById('val-out-stock');
const valCategories = document.getElementById('val-categories');

// Modals
const addModal = document.getElementById('add-modal');
const editModal = document.getElementById('edit-modal');

// Init
document.addEventListener('DOMContentLoaded', () => {
    fetchInventory();
    
    // Auto-scroll chat to bottom
    chatBox.scrollTop = chatBox.scrollHeight;
});

// --------------------------------------------------
// DATA INGESTION & CALCULATIONS
// --------------------------------------------------

async function fetchInventory() {
    try {
        const response = await fetch('/api/inventory');
        if (!response.ok) throw new Error('Failed to fetch inventory');
        inventoryData = await response.json();
        
        renderInventoryTable(inventoryData);
        updateAnalytics(inventoryData);
    } catch (error) {
        console.error('Error fetching inventory:', error);
        inventoryTableBody.innerHTML = `
            <tr>
                <td colspan="6" class="table-loading text-danger">
                    Error loading database catalog. Make sure the backend server is running.
                </td>
            </tr>
        `;
    }
}

function updateAnalytics(data) {
    let totalQty = 0;
    let lowStockCount = 0;
    let outStockCount = 0;
    const categoriesSet = new Set();

    data.forEach(item => {
        totalQty += item.quantity;
        if (item.quantity === 0) {
            outStockCount++;
        } else if (item.quantity < 20) {
            lowStockCount++;
        }
        if (item.category) {
            categoriesSet.add(item.category);
        }
    });

    valTotalStock.textContent = totalQty.toLocaleString();
    valLowStock.textContent = lowStockCount;
    valOutStock.textContent = outStockCount;
    valCategories.textContent = categoriesSet.size;

    // Apply pulse anims to alerts if critical count > 0
    const outCard = document.getElementById('stat-out-stock');
    if (outStockCount > 0) {
        outCard.classList.add('glow-red');
    } else {
        outCard.classList.remove('glow-red');
    }

    const lowCard = document.getElementById('stat-low-stock');
    if (lowStockCount > 0) {
        lowCard.classList.add('glow-yellow');
    } else {
        lowCard.classList.remove('glow-yellow');
    }
}

// Format ISO/SQLite DateTime to clean UI display
function formatDateTime(dbDateStr) {
    if (!dbDateStr) return 'N/A';
    try {
        // Handle SQLite default UTC string
        const dateVal = new Date(dbDateStr.replace(' ', 'T') + 'Z');
        if (isNaN(dateVal.getTime())) {
            // Fallback for custom formats
            return dbDateStr;
        }
        
        const now = new Date();
        const diffMs = now - dateVal;
        const diffMins = Math.floor(diffMs / (1000 * 60));
        
        if (diffMins < 1) return 'Just now';
        if (diffMins < 60) return `${diffMins}m ago`;
        
        const hours = dateVal.getHours();
        const mins = String(dateVal.getMinutes()).padStart(2, '0');
        const ampm = hours >= 12 ? 'PM' : 'AM';
        const displayHours = hours % 12 || 12;
        
        const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
        return `${dateVal.getDate()} ${months[dateVal.getMonth()]}, ${displayHours}:${mins} ${ampm}`;
    } catch (e) {
        return dbDateStr;
    }
}

// --------------------------------------------------
// TABLE RENDERING & FILTERS
// --------------------------------------------------

function renderInventoryTable(data) {
    if (data.length === 0) {
        inventoryTableBody.innerHTML = `
            <tr>
                <td colspan="7" class="table-loading">No items match current filters.</td>
            </tr>
        `;
        return;
    }

    inventoryTableBody.innerHTML = data.map(item => {
        // Stock status
        let badgeClass = 'ok';
        let statusLabel = 'In Stock';
        if (item.quantity === 0) {
            badgeClass = 'crit';
            statusLabel = 'Out of Stock';
        } else if (item.quantity < 20) {
            badgeClass = 'warn';
            statusLabel = 'Low Stock';
        }

        return `
            <tr id="item-row-${item.id}">
                <td class="item-name-cell">${escapeHtml(item.name)}</td>
                <td class="text-secondary">${escapeHtml(item.sku_size || 'Standard')}</td>
                <td><span class="category-tag">${escapeHtml(item.category || 'Surgical')}</span></td>
                <td class="text-secondary">INR ₹${(item.price || 0.0).toFixed(2)}</td>
                <td>
                     <span class="stock-badge ${badgeClass}">
                        ${item.quantity} units
                    </span>
                </td>
                <td class="text-secondary">${formatDateTime(item.last_updated)}</td>
                <td class="text-right">
                    <div class="table-actions">
                        <button class="action-btn" title="Adjust Stock" onclick="openEditModal(${item.id}, '${escapeQuote(item.name)}', '${escapeQuote(item.sku_size)}', ${item.quantity}, ${item.price || 0})">
                            <svg viewBox="0 0 24 24" width="16" height="16" stroke="currentColor" stroke-width="2" fill="none"><polygon points="16 3 21 8 8 21 3 21 3 16 16 3"></polygon></svg>
                        </button>
                        <button class="action-btn delete-btn" title="Remove Product" onclick="deleteItem(${item.id}, '${escapeQuote(item.name)}')">
                            <svg viewBox="0 0 24 24" width="16" height="16" stroke="currentColor" stroke-width="2" fill="none"><polyline points="3 6 5 6 21 6"></polyline><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"></path></svg>
                        </button>
                    </div>
                </td>
            </tr>
        `;
    }).join('');
}

function filterInventory() {
    const query = searchInput.value.toLowerCase().trim();
    const cat = categoryFilter.value;

    const filtered = inventoryData.filter(item => {
        const matchesQuery = item.name.toLowerCase().includes(query) || 
                             (item.sku_size && item.sku_size.toLowerCase().includes(query));
        const matchesCat = cat === 'ALL' || item.category === cat;
        return matchesQuery && matchesCat;
    });

    renderInventoryTable(filtered);
}

// --------------------------------------------------
// MANUAL INVENTORY ACTIONS (REST)
// --------------------------------------------------

function openAddModal() {
    addModal.classList.add('active');
}

function closeAddModal() {
    addModal.classList.remove('active');
    document.getElementById('add-item-form').reset();
}

async function submitAddItem(e) {
    e.preventDefault();
    const name = document.getElementById('new-item-name').value;
    const sku_size = document.getElementById('new-item-size').value;
    const price = document.getElementById('new-item-price').value;
    const quantity = document.getElementById('new-item-quantity').value;
    const category = document.getElementById('new-item-category').value;

    try {
        const response = await fetch('/api/inventory', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ name, sku_size, category, quantity, price })
        });

        const data = await response.json();
        if (!response.ok) throw new Error(data.error || 'Failed to add item');

        closeAddModal();
        fetchInventory();
        appendSystemChatMessage(`Manual Insert: Created item "${data.name} (${data.sku_size})" in Catalog.`);
    } catch (err) {
        alert(err.message);
    }
}

function openEditModal(id, name, size, quantity, price) {
    document.getElementById('edit-item-id').value = id;
    document.getElementById('edit-item-details').textContent = `${name} (${size || 'Standard'})`;
    document.getElementById('edit-item-quantity').value = quantity;
    document.getElementById('edit-item-price').value = price || 0;
    editModal.classList.add('active');
}

function closeEditModal() {
    editModal.classList.remove('active');
}

function adjustQtyInput(amount) {
    const qtyInput = document.getElementById('edit-item-quantity');
    let val = parseInt(qtyInput.value) || 0;
    val = Math.max(0, val + amount);
    qtyInput.value = val;
}

async function submitEditQty(e) {
    e.preventDefault();
    const id = document.getElementById('edit-item-id').value;
    const quantity = document.getElementById('edit-item-quantity').value;
    const price = document.getElementById('edit-item-price').value;

    try {
        const response = await fetch(`/api/inventory/${id}`, {
            method: 'PUT',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ quantity, price })
        });

        const data = await response.json();
        if (!response.ok) throw new Error(data.error || 'Failed to update stock');

        closeEditModal();
        fetchInventory();
    } catch (err) {
        alert(err.message);
    }
}

async function deleteItem(id, name) {
    if (!confirm(`Are you sure you want to delete "${name}" from surgical inventory?`)) return;

    try {
        const response = await fetch(`/api/inventory/${id}`, {
            method: 'DELETE'
        });
        const data = await response.json();
        if (!response.ok) throw new Error(data.error || 'Failed to delete');

        fetchInventory();
        appendSystemChatMessage(`Manual Delete: Removed "${name}" from Catalog.`);
    } catch (err) {
        alert(err.message);
    }
}

// --------------------------------------------------
// AI CHATBOT LOGIC
// --------------------------------------------------

function handleChatKey(e) {
    if (e.key === 'Enter') {
        sendChatMessage();
    }
}

function applySuggestion(text) {
    chatInput.value = text;
    sendChatMessage();
}

async function sendChatMessage() {
    const text = chatInput.value.trim();
    if (!text) return;

    // Clear input
    chatInput.value = '';

    // Render User message
    appendChatMessage('user', text);

    // Render typing indicator
    const indicator = appendTypingIndicator();
    chatBox.scrollTop = chatBox.scrollHeight;

    try {
        const response = await fetch('/api/chat', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ message: text })
        });
        
        const data = await response.json();
        
        // Remove indicator
        indicator.remove();

        if (response.ok) {
            if (data.items) {
                lastChatQueryResult = data.items;
            }
            if (data.isPdfCommand) {
                appendPdfDownloadMessage(data.response);
            } else if (data.txnType && data.items && data.items.length > 0) {
                appendChatMessage('bot', data.response, data.items[0], data.txnType, data.txnQty);
            } else {
                appendChatMessage('bot', data.response);
            }
            // Refresh inventory table instantly to show updates
            fetchInventory();
        } else {
            appendChatMessage('bot', `⚠️ Error processing: ${data.error || 'Unknown error'}`);
        }
    } catch (error) {
        indicator.remove();
        appendChatMessage('bot', `⚠️ Could not reach inventory service server: ${error.message}`);
    }
    chatBox.scrollTop = chatBox.scrollHeight;
}

function appendChatMessage(sender, text, txnItem = null, txnType = null, txnQty = null) {
    const now = new Date();
    const mins = String(now.getMinutes()).padStart(2, '0');
    const timeStr = `${now.getHours() % 12 || 12}:${mins} ${now.getHours() >= 12 ? 'PM' : 'AM'}`;

    const msgDiv = document.createElement('div');
    msgDiv.className = `message ${sender}-msg`;
    
    // Parse bold text markdown in chat **text**
    const formattedText = parseMarkdown(text);

    let htmlContent = `<div class="msg-content">${formattedText}`;
    if (txnItem) {
        htmlContent += `
            <div style="margin-top: 0.75rem;">
                <button class="pdf-btn" style="width: auto; max-width: 180px; gap: 6px; display: inline-flex;" onclick="printReceipt('${escapeQuote(txnItem.name)}', '${escapeQuote(txnItem.sku_size || 'Standard')}', '${escapeQuote(txnItem.category || 'Surgical Instruments')}', '${txnType}', ${txnQty}, ${txnItem.quantity}, ${txnItem.price || 10.00})">
                    <svg viewBox="0 0 24 24" width="12" height="12" stroke="currentColor" stroke-width="2.5" fill="none"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"></path><polyline points="14 2 14 8 20 8"></polyline><line x1="16" y1="13" x2="8" y2="13"></line><line x1="16" y1="17" x2="8" y2="17"></line></svg>
                    Print Bill / Receipt
                </button>
            </div>
        `;
    }
    htmlContent += `</div><span class="msg-time">${timeStr}</span>`;

    msgDiv.innerHTML = htmlContent;
    chatBox.appendChild(msgDiv);
    chatBox.scrollTop = chatBox.scrollHeight;
}

function appendSystemChatMessage(text) {
    const msgDiv = document.createElement('div');
    msgDiv.className = `message system-msg`;
    msgDiv.innerHTML = `<div class="msg-content">${escapeHtml(text)}</div>`;
    chatBox.appendChild(msgDiv);
    chatBox.scrollTop = chatBox.scrollHeight;
}

function appendTypingIndicator() {
    const indicatorDiv = document.createElement('div');
    indicatorDiv.className = 'message bot-msg';
    indicatorDiv.innerHTML = `
        <div class="msg-content">
            <div class="typing-indicator">
                <span class="typing-dot"></span>
                <span class="typing-dot"></span>
                <span class="typing-dot"></span>
            </div>
        </div>
    `;
    chatBox.appendChild(indicatorDiv);
    return indicatorDiv;
}

// --------------------------------------------------
// HELPERS
// --------------------------------------------------

function escapeHtml(unsafe) {
    return unsafe
        .replace(/&/g, "&amp;")
        .replace(/</g, "&lt;")
        .replace(/>/g, "&gt;")
        .replace(/"/g, "&quot;")
        .replace(/'/g, "&#039;");
}

function escapeQuote(str) {
    return str.replace(/'/g, "\\'");
}

function parseMarkdown(text) {
    // Basic Markdown parser for chat boxes
    // Escape standard characters, then convert **bold** and \n lists
    let html = escapeHtml(text);
    
    // Bold matching
    html = html.replace(/\*\*(.*?)\*\*/g, '<strong>$1</strong>');
    
    // Bullet points conversion
    if (html.includes('- ')) {
        const lines = html.split('\n');
        let inList = false;
        const formattedLines = lines.map(line => {
            if (line.startsWith('- ')) {
                let segment = '';
                if (!inList) {
                    segment += '<ul>';
                    inList = true;
                }
                segment += `<li>${line.substring(2)}</li>`;
                return segment;
            } else {
                let segment = '';
                if (inList) {
                    segment += '</ul>';
                    inList = false;
                }
                segment += `<p>${line}</p>`;
                return segment;
            }
        });
        if (inList) {
            formattedLines.push('</ul>');
        }
        html = formattedLines.join('');
    }
    
    return html;
}

// --------------------------------------------------
// SPEECH RECOGNITION (VOICENOTE INPUT)
// --------------------------------------------------

function toggleVoiceInput() {
    const micBtn = document.getElementById('chat-mic-btn');
    if (!micBtn) return;

    const SpeechRecognition = window.SpeechRecognition || window.webkitSpeechRecognition;
    if (!SpeechRecognition) {
        alert('Web Speech API is not supported in this browser. Please try using Google Chrome, Edge, or Safari.');
        return;
    }

    if (!recognition) {
        recognition = new SpeechRecognition();
        recognition.continuous = false;
        recognition.interimResults = false;
        recognition.lang = 'en-IN';

        recognition.onstart = () => {
            isListening = true;
            micBtn.classList.add('recording');
            chatInput.placeholder = "Listening...";
        };

        recognition.onresult = (event) => {
            const transcript = event.results[0][0].transcript;
            chatInput.value = transcript;
        };

        recognition.onerror = (event) => {
            console.error('Speech recognition error:', event.error);
            stopListening();
        };

        recognition.onend = () => {
            stopListening();
        };
    }

    if (isListening) {
        recognition.stop();
    } else {
        recognition.start();
    }
}

function stopListening() {
    isListening = false;
    const micBtn = document.getElementById('chat-mic-btn');
    if (micBtn) {
        micBtn.classList.remove('recording');
    }
    if (chatInput) {
        chatInput.placeholder = "Type or speak stock update...";
    }
}

// --------------------------------------------------
// AI CATALOGUE GENERATOR (PDF)
// --------------------------------------------------

function generateFullPDF() {
    generateInventoryPDF(inventoryData, 'Full Database Catalog');
}

function generateQueriedPDF() {
    if (!lastChatQueryResult || lastChatQueryResult.length === 0) {
        alert('No queried items found to download. Please query items in chatbot first (e.g. "show gloves").');
        return;
    }
    generateInventoryPDF(lastChatQueryResult, 'Last Queried Stock Items');
}

function generateInventoryPDF(items, scopeName) {
    if (!items || items.length === 0) {
        alert('No items found in catalog.');
        return;
    }

    try {
        const { jsPDF } = window.jspdf;
        const doc = new jsPDF();

        // 1. Header block (teal background)
        doc.setFillColor(15, 118, 110);
        doc.rect(0, 0, 210, 40, 'F');

        // Header Text
        doc.setTextColor(255, 255, 255);
        doc.setFont("Helvetica", "bold");
        doc.setFontSize(22);
        doc.text("STERIS SURGICAL CATALOGUE", 14, 20);

        doc.setFont("Helvetica", "normal");
        doc.setFontSize(10);
        doc.text(`Scope: ${scopeName}  |  Generated on: ${new Date().toLocaleString()}`, 14, 30);

        // 2. Overview Stats Box
        let totalItems = items.length;
        let totalQty = items.reduce((sum, item) => sum + item.quantity, 0);

        doc.setFillColor(248, 250, 252);
        doc.setDrawColor(226, 232, 240);
        doc.rect(14, 48, 182, 16, 'FD');

        doc.setTextColor(15, 23, 42);
        doc.setFontSize(10);
        doc.setFont("Helvetica", "bold");
        doc.text("SUMMARY REPORT", 20, 58);
        doc.setFont("Helvetica", "normal");
        doc.text(`Total SKU Rows: ${totalItems}   |   Total Stock Units: ${totalQty}`, 65, 58);

        // 3. Grid Table
        doc.autoTable({
            head: [['Item Name', 'Size / SKU', 'Category', 'Unit Price', 'Quantity', 'Last Updated']],
            body: items.map(item => [
                item.name,
                item.sku_size || 'Standard',
                item.category || 'Surgical Instruments',
                `INR ${(item.price || 0.0).toFixed(2)}`,
                `${item.quantity} units`,
                formatDateTime(item.last_updated)
            ]),
            startY: 70,
            theme: 'grid',
            styles: {
                font: 'Helvetica',
                fontSize: 9,
                cellPadding: 4,
            },
            headStyles: {
                fillColor: [15, 118, 110], // Teal accent
                textColor: [255, 255, 255],
                fontStyle: 'bold',
            },
            alternateRowStyles: {
                fillColor: [248, 250, 252]
            },
            margin: { left: 14, right: 14 },
            didDrawPage: (data) => {
                const str = `Page ${doc.internal.getNumberOfPages()}`;
                doc.setFontSize(8);
                doc.setTextColor(148, 163, 184);
                doc.text(str, 14, doc.internal.pageSize.height - 10);
                doc.text("CONFIDENTIAL - FOR STERIS HOSPITAL CLINICAL STAFF ONLY", 70, doc.internal.pageSize.height - 10);
            }
        });

        // Open in new tab (allows user to view and print immediately)
        const blobUrl = doc.output('bloburl');
        window.open(blobUrl, '_blank');
    } catch (error) {
        console.error('Failed to generate PDF:', error);
        alert('PDF Generation failed: ' + error.message);
    }
}

function appendPdfDownloadMessage(text) {
    const now = new Date();
    const mins = String(now.getMinutes()).padStart(2, '0');
    const timeStr = `${now.getHours() % 12 || 12}:${mins} ${now.getHours() >= 12 ? 'PM' : 'AM'}`;

    const msgDiv = document.createElement('div');
    msgDiv.className = `message bot-msg`;
    
    const hasQueryContext = lastChatQueryResult && lastChatQueryResult.length > 0;
    const queryContextLabel = hasQueryContext ? `Queried Items (${lastChatQueryResult.length})` : 'No Recent Query';

    msgDiv.innerHTML = `
        <div class="msg-content">
            <p>${escapeHtml(text)}</p>
            <div class="pdf-download-card">
                <div class="pdf-download-title">
                    <svg viewBox="0 0 24 24" width="14" height="14" stroke="currentColor" stroke-width="2.5" fill="none"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"></path><polyline points="14 2 14 8 20 8"></polyline><line x1="16" y1="13" x2="8" y2="13"></line><line x1="16" y1="17" x2="8" y2="17"></line></svg>
                    AI CATALOGUE GENERATOR
                </div>
                <div class="pdf-download-buttons">
                    <button class="pdf-btn" onclick="generateFullPDF()">
                        Full Stock (${inventoryData.length})
                    </button>
                    <button class="pdf-btn" onclick="generateQueriedPDF()" ${hasQueryContext ? '' : 'disabled style="opacity: 0.5; cursor: not-allowed;"'}>
                        ${queryContextLabel}
                    </button>
                </div>
            </div>
        </div>
        <span class="msg-time">${timeStr}</span>
    `;

    chatBox.appendChild(msgDiv);
    chatBox.scrollTop = chatBox.scrollHeight;
}

// --------------------------------------------------
// STOCK UPDATE TRANSACTION BILL RECEIPT (PDF)
// --------------------------------------------------

function printReceipt(name, size, category, type, qty, newQty, price = 10.00) {
    try {
        const { jsPDF } = window.jspdf;
        const doc = new jsPDF();

        // 1. Header block
        doc.setFillColor(15, 118, 110);
        doc.rect(0, 0, 210, 35, 'F');

        // Brand
        doc.setTextColor(255, 255, 255);
        doc.setFont("Helvetica", "bold");
        doc.setFontSize(20);
        doc.text("STERIS SURGICAL SUPPLIES", 14, 18);
        
        doc.setFontSize(9);
        doc.setFont("Helvetica", "normal");
        doc.text("Clinical Stock Inventory System  |  Tax Invoice", 14, 27);

        // 2. Billing Meta Details
        doc.setTextColor(15, 23, 42);
        doc.setFontSize(10);
        
        // Left Column (Invoice Info)
        doc.setFont("Helvetica", "bold");
        doc.text("INVOICE DETAILS", 14, 48);
        const invId = `INV-${Math.floor(100000 + Math.random() * 900000)}`;
        doc.setFont("Helvetica", "normal");
        doc.text(`Invoice Number: ${invId}`, 14, 54);
        doc.text(`Date & Time: ${new Date().toLocaleString()}`, 14, 60);
        doc.text(`Transaction: ${type === 'add' ? 'Stock Refill (IN)' : 'Stock Dispatch (OUT)'}`, 14, 66);

        // Right Column (Bill To)
        doc.setFont("Helvetica", "bold");
        doc.text("BILL TO / ACCOUNT", 120, 48);
        doc.setFont("Helvetica", "normal");
        if (type === 'add') {
            doc.text("STERIS Central Storage Unit", 120, 54);
            doc.text("Hospital Inventory Account", 120, 60);
        } else {
            doc.text("Clinical Ward / Operating Room Dept", 120, 54);
            doc.text("Departmental Dispensing Account", 120, 60);
        }

        // 3. Calculation values
        const unitPrice = parseFloat(price) || 0.0;
        const subtotal = qty * unitPrice;
        const taxRate = 0.05; // 5% GST/Sales Tax
        const taxAmount = subtotal * taxRate;
        const grandTotal = subtotal + taxAmount;

        // 4. Grid Table for Receipt
        doc.autoTable({
            head: [['Surgical Item Description', 'Size / SKU', 'Qty', 'Unit Price', 'Total Price']],
            body: [
                [name, size || 'Standard', `${qty} units`, `INR ${unitPrice.toFixed(2)}`, `INR ${subtotal.toFixed(2)}`]
            ],
            startY: 75,
            theme: 'grid',
            styles: {
                font: 'Helvetica',
                fontSize: 9,
                cellPadding: 6,
            },
            headStyles: {
                fillColor: [15, 118, 110],
                textColor: [255, 255, 255],
                fontStyle: 'bold',
            },
            margin: { left: 14, right: 14 }
        });

        // 5. Total calculations area
        const finalY = doc.lastAutoTable.finalY + 10;
        doc.setFontSize(9);
        
        doc.setFont("Helvetica", "bold");
        doc.text("Subtotal:", 135, finalY);
        doc.setFont("Helvetica", "normal");
        doc.text(`INR ${subtotal.toFixed(2)}`, 175, finalY, { align: 'right' });

        doc.setFont("Helvetica", "bold");
        doc.text("Tax / GST (5.0%):", 135, finalY + 6);
        doc.setFont("Helvetica", "normal");
        doc.text(`INR ${taxAmount.toFixed(2)}`, 175, finalY + 6, { align: 'right' });

        // Border line
        doc.setDrawColor(226, 232, 240);
        doc.line(130, finalY + 10, 180, finalY + 10);

        doc.setFont("Helvetica", "bold");
        doc.setFontSize(10);
        doc.text("Grand Total:", 135, finalY + 16);
        doc.text(`INR ${grandTotal.toFixed(2)}`, 175, finalY + 16, { align: 'right' });

        // Signature area
        const sigY = finalY + 30;
        doc.setFontSize(9);
        doc.setFont("Helvetica", "bold");
        doc.text("Issued by:", 14, sigY);
        doc.setFont("Helvetica", "normal");
        doc.text("STERIS Digital Inventory Assistant", 14, sigY + 6);

        doc.setFont("Helvetica", "bold");
        doc.text("Authorized Signature:", 120, sigY);
        doc.setDrawColor(148, 163, 184);
        doc.line(120, sigY + 8, 180, sigY + 8);

        // Open in new tab
        const blobUrl = doc.output('bloburl');
        window.open(blobUrl, '_blank');
    } catch (error) {
        console.error('Failed to print receipt:', error);
        alert('Receipt generation failed: ' + error.message);
    }
}
